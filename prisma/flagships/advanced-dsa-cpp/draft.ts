export type Check = [
  prompt: string,
  correct: string,
  wrongA: string,
  wrongB: string,
  wrongC: string,
  evidence: string,
];

export interface LessonDraft {
  summary: string;
  objectives: [string, string, ...string[]];
  explanation: string[];
  code: string;
  lab: string;
  checks: [Check, Check, Check, Check, Check];
}
