export type MasteryStatus =
  | "untested"
  | "struggling"
  | "developing"
  | "strong"
  | "mastered";

export interface SubTopic {
  id: string;
  title: string;
  description: string;
  mastery: MasteryStatus;
  userFlaggedWeak: boolean;
  scoreHistory: number[];
  lastPracticedAt?: string;
}

export interface Topic {
  id: string;
  title: string;
  description?: string;
  subTopics: SubTopic[];
}

export interface Question {
  id: string;
  subTopicId: string;
  subTopicTitle: string;
  topicTitle: string;
  prompt: string;
  maxMarks: number;
  difficulty: "foundation" | "intermediate" | "extended";
  expectedKeyPoints: string[];
  modelAnswer: string;
}

export interface QuestionAttempt {
  id: string;
  questionId: string;
  subTopicId: string;
  subTopicTitle: string;
  mode: "diagnostic" | "revision";
  prompt: string;
  maxMarks: number;
  userAnswer: string;
  awardedMarks: number;
  percentage: number;
  feedback: string;
  strengths: string[];
  gaps: string[];
  modelAnswer: string;
  createdAt: string;
}

export interface LearnerSet {
  id: string;
  title: string;
  level: string;
  subject: string;
  examBoard?: string;
  topicsInput: string;
  sourceNotes?: string;
  topics: Topic[];
  diagnosticCompleted: boolean;
  diagnosticQuestions: Question[];
  diagnosticIndex: number;
  attempts: QuestionAttempt[];
  createdAt: string;
  updatedAt: string;
}
