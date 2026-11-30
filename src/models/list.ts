import { Item } from "./item";

export type ListType = 'gift' | 'general';

export interface List {
  id?: string;
  name: string;
  type?: ListType;
  items?: Item[];
  creatorID: string; // ID
  creatorUid?: string;
  shortUrl?: string;
  ideas?: string;
  searchable?: boolean;
  lastModified?: string;
  lastAvailabilityCheckDate?: string; // YYYY-MM-DD in owner's local calendar date
}

export interface SearchableListResult {
  id: string;
  name: string;
  type: ListType;
  shortUrl?: string;
  creatorName: string;
  lastModified?: string;
}
