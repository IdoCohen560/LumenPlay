export interface Choice {
    id: string;
    labels: Record<string, string>;
    to: string;
    requires: string[];
    sets: string[];
}
export interface Script {
    revision: string;
    start: string;
    locale: string;
    nodes: {
        id: string;
        choices: Choice[];
    }[];
    lines: {
        id: string;
        locale: string;
        speaker: string;
        text: string;
        audio: string | null;
        duration: number;
    }[];
}
export interface Bookmark {
    version: 1;
    revision: string;
    locale: string;
    history: string[];
    skipped: boolean;
}
export declare function conversation(script: Script, saved?: Bookmark): {
    language: (value: string) => void;
    view: () => {
        audio: string | null;
        skipped: boolean;
        choices: {
            id: string;
            label: string;
        }[];
        flags: string[];
        id: string;
        locale: string;
        speaker: string;
        text: string;
        duration: number;
    };
    choose: (id: string) => void;
    skip(): void;
    save(): Bookmark;
};
