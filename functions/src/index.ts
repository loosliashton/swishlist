const functions = require('firebase-functions');
const admin = require('firebase-admin');
const nodeCrypto = require('crypto');

if (!admin.apps.length) {
  admin.initializeApp();
}

// Get suggestions
const {
  GoogleGenerativeAI,
  HarmCategory,
  HarmBlockThreshold,
} = require('@google/generative-ai');
const apiKey = functions.config().gemini?.key;
const gemini = apiKey ? new GoogleGenerativeAI(apiKey) : null;

const model = gemini
  ? gemini.getGenerativeModel({
      model: 'gemini-3.5-flash-lite',
    })
  : null;

const generationConfig = {
  temperature: 1,
  topP: 0.95,
  topK: 40,
  maxOutputTokens: 8192,
  responseMimeType: 'application/json',
};

exports.getSuggestions = functions.https.onCall(
  async (data: { list: any }, context: any) => {
    if (!model) {
      throw new functions.https.HttpsError(
        'failed-precondition',
        'Suggestions service is not configured.',
      );
    }
    const listPurpose =
      data.list?.type === 'general' ? 'a list' : 'a gift list';
    const parts = [
      { text: generateContentString(data.list) },
      {
        text: `I'm putting together ${listPurpose} and need suggestions on what to add. Make sure the suggestions are related to the list I provide. Provide at least one suggestion for every two items in the provided list. Provide your suggestions in the form of a JSON array in an object called 'suggestions'. Please return the following JSON for each suggestion: {name: string, description: string}. `,
      },
    ];

    const result = await model.generateContent({
      contents: [{ role: 'user', parts }],
      generationConfig,
    });

    return result;

    function generateContentString(list: any): string {
      let content =
        'Here is my current list of items. Please give me at least two suggestions (preferably more) to add to the list. \n';
      if (!list.items) return content;
      for (let item of list.items) {
        content += `Item: ${item.name}\n; `;
        if (item.url) content += `URL: ${item.url}\n`;
        if (item.description) content += `Description: ${item.description}\n`;
      }
      return content;
    }
  },
);

// Get Amazon links
const amazonAsin = require('amazon-asin');

exports.getAmazonLinks = functions.https.onCall(
  async (data: { url: string }, context: any) => {
    const storeId = 'swishlist0c-20';
    const result = await amazonAsin.asyncParseAsin(data.url);
    if (!result.ASIN) return { keepaUrl: '', affiliateUrl: data.url };
    let keepaUrl = `https://keepa.com/#!search/1-${result.ASIN}`;
    // Preserve any existing affiliate tags
    let affiliateUrl = data.url.includes('tag=')
      ? null
      : `https://www.amazon.com/dp/${result.ASIN}/ref=nosim?tag=${storeId}`;
    return {
      keepaUrl,
      affiliateUrl,
    };
  },
);

// Search searchable lists by exact email address
const SEARCH_RATE_LIMIT_MAX = 15;
const SEARCH_RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000; // 10 minutes
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function normalizeEmail(email: string): string {
  const clean = (email || '').toLowerCase().trim();
  const parts = clean.split('@');
  if (parts.length !== 2) return clean;
  const [local, domain] = parts;
  if (domain === 'gmail.com' || domain === 'googlemail.com') {
    return `${local.replace(/\./g, '')}@gmail.com`;
  }
  return clean;
}

function getRateLimitKey(context: any): string {
  if (context?.auth?.uid) {
    return `uid_${nodeCrypto
      .createHash('sha256')
      .update(String(context.auth.uid))
      .digest('hex')
      .slice(0, 32)}`;
  }
  const forwardedHeader = context?.rawRequest?.headers?.['x-forwarded-for'];
  const forwardedValues = Array.isArray(forwardedHeader)
    ? forwardedHeader
    : typeof forwardedHeader === 'string'
      ? [forwardedHeader]
      : [];
  const forwardedParts = forwardedValues
    .flatMap((val) => (typeof val === 'string' ? val.split(',') : []))
    .map((ip) => ip.trim())
    .filter(Boolean);
  const rawIp =
    (forwardedParts.length > 0
      ? forwardedParts[forwardedParts.length - 1]
      : '') ||
    context?.rawRequest?.socket?.remoteAddress ||
    context?.rawRequest?.ip ||
    'unknown';
  return `ip_${nodeCrypto
    .createHash('sha256')
    .update(String(rawIp))
    .digest('hex')
    .slice(0, 32)}`;
}

exports.searchListsByEmail = functions.https.onCall(
  async (data: { email?: string }, context: any) => {
    const rawEmail = typeof data?.email === 'string' ? data.email.trim() : '';
    const cleanEmail = rawEmail.toLowerCase();

    if (!cleanEmail || cleanEmail.length > 254 || !EMAIL_REGEX.test(cleanEmail)) {
      throw new functions.https.HttpsError(
        'invalid-argument',
        'Please enter a valid email address.',
      );
    }

    const db = admin.firestore();
    const now = Date.now();
    const rateLimitKey = getRateLimitKey(context);
    const rateLimitRef = db.collection('searchRateLimits').doc(rateLimitKey);

    await db.runTransaction(async (tx: any) => {
      const snap = await tx.get(rateLimitRef);
      const existing = snap.exists ? snap.data() : null;
      const windowStart =
        existing && typeof existing.windowStart === 'number'
          ? existing.windowStart
          : 0;
      const count =
        existing && typeof existing.count === 'number' ? existing.count : 0;

      if (now - windowStart < SEARCH_RATE_LIMIT_WINDOW_MS) {
        if (count >= SEARCH_RATE_LIMIT_MAX) {
          throw new functions.https.HttpsError(
            'resource-exhausted',
            'Too many searches. Please try again in a few minutes.',
          );
        }
        tx.set(
          rateLimitRef,
          {
            windowStart,
            count: count + 1,
            updatedAt: now,
            expiresAt: admin.firestore.Timestamp.fromMillis(
              windowStart + SEARCH_RATE_LIMIT_WINDOW_MS,
            ),
          },
          { merge: true },
        );
      } else {
        tx.set(rateLimitRef, {
          windowStart: now,
          count: 1,
          updatedAt: now,
          expiresAt: admin.firestore.Timestamp.fromMillis(
            now + SEARCH_RATE_LIMIT_WINDOW_MS,
          ),
        });
      }
    });

    const normalized = normalizeEmail(cleanEmail);
    let userSnap = await db
      .collection('users')
      .where('normalizedEmail', '==', normalized)
      .limit(1)
      .get();

    if (userSnap.empty) {
      userSnap = await db
        .collection('users')
        .where('email', '==', cleanEmail)
        .limit(1)
        .get();
    }

    // Return identical empty result whether user exists or has no searchable lists
    if (userSnap.empty) {
      return { lists: [] };
    }

    const userData = userSnap.docs[0].data() || {};
    const listIds: string[] = Array.isArray(userData.lists)
      ? Array.from(
          new Set<string>(
            (userData.lists as unknown[]).filter(
              (id): id is string => typeof id === 'string' && id.length > 0,
            ),
          ),
        )
      : [];

    if (!listIds.length) {
      return { lists: [] };
    }

    const listDocs: any[] = [];
    for (let i = 0; i < listIds.length; i += 100) {
      const chunk = listIds.slice(i, i + 100);
      const refs = chunk.map((id) => db.collection('lists').doc(id));
      const docs = await db.getAll(...refs);
      listDocs.push(...docs);
    }

    const creatorName =
      typeof userData.name === 'string' && userData.name.trim()
        ? userData.name.trim()
        : 'Swishlist User';

    const isListSearchable = (listData: any): boolean => {
      if (typeof listData?.searchable === 'boolean') {
        return listData.searchable;
      }
      return (listData?.type ?? 'gift') === 'gift';
    };

    const lists = listDocs
      .filter((doc) => doc.exists && isListSearchable(doc.data()))
      .map((doc) => {
        const listData = doc.data();
        return {
          id: doc.id,
          name: listData.name || 'Untitled List',
          type: listData.type === 'general' ? 'general' : 'gift',
          ...(listData.shortUrl ? { shortUrl: listData.shortUrl } : {}),
          creatorName,
          ...(listData.lastModified ? { lastModified: listData.lastModified } : {}),
        };
      });

    return { lists };
  },
);
