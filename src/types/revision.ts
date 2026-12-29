export type MasteryStatus =
  | "untested"
  | "struggling"
  | "developing"
  | "strong"
  | "mastered";

export type TermMasteryStatus = "untested" | "learning" | "mastered";

export interface TermItem {
  id: string;
  term: string;
  definition: string;
  examTip?: string;
  mastery: TermMasteryStatus;
  attemptsCount: number;
  correctCount: number;
}

export interface SubTopic {
  id: string;
  title: string;
  description: string;
  mastery: MasteryStatus;
  userFlaggedWeak: boolean;
  scoreHistory: number[];
  keyTerms: string[];
  terms: TermItem[];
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
  aspect?: string;
  prompt: string;
  maxMarks: number;
  difficulty: "foundation" | "intermediate" | "extended";
  expectedKeyPoints: string[];
  modelAnswer?: string;
}

export interface QuestionAttempt {
  id: string;
  questionId: string;
  subTopicId: string;
  subTopicTitle: string;
  mode: "diagnostic" | "revision" | "exam" | "terminology";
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

export interface ExamPart {
  id: string;
  label: string; // e.g. "(a)", "(b)(i)", "(c)"
  subTopicId: string;
  subTopicTitle: string;
  prompt: string;
  maxMarks: number;
  expectedKeyPoints: string[];
  modelAnswer?: string;
}

export interface ExamScenarioQuestion {
  id: string;
  questionNumber: number;
  title: string;
  topicFocus: string;
  scenario: string;
  dataOrContext?: string;
  totalMarks: number;
  parts: ExamPart[];
}

export interface ExamPartGrade {
  partId: string;
  label: string;
  subTopicId: string;
  subTopicTitle: string;
  maxMarks: number;
  awardedMarks: number;
  percentage: number;
  userAnswer: string;
  feedback: string;
  strengths: string[];
  gaps: string[];
  modelAnswer: string;
}

export interface ExamSessionAttempt {
  id: string;
  title: string;
  totalMarks: number;
  awardedMarks: number;
  percentage: number;
  overallFeedback: string;
  scenarios: Array<{
    scenarioId: string;
    title: string;
    scenario: string;
    dataOrContext?: string;
    partGrades: ExamPartGrade[];
  }>;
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
  diagnosticGeneratedSubTopicIds: string[];
  diagnosticIndex: number;
  diagnosticSkippedIds?: string[];
  attempts: QuestionAttempt[];
  examAttempts: ExamSessionAttempt[];
  preloadedExamScenarios?: ExamScenarioQuestion[];
  createdAt: string;
  updatedAt: string;
}
