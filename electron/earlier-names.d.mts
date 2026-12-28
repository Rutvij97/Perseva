export declare function earlierForms(now: string): string[];
export declare function earlierForm(now: string): string;
export declare function startsAsNowOrEarlier(value: string, nowPrefix: string): boolean;
export declare function asNow(value: string, nowPrefix: string): string;
export declare function keptUnder<T>(now: string, read: (name: string) => T | undefined | null): T | undefined;
export declare function withEarlierForms<T extends Record<string, string>>(headers: T): T & Record<string, string>;
