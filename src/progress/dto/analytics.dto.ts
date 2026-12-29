import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { CategoryType, JlptLevel, QuestionType } from "@prisma/client";

/* -------------------------------------------------------------------------- */
/* 1. Overview Analytics DTOs                                                 */
/* -------------------------------------------------------------------------- */

export class AnalyticsQuizSummaryDto {
  @ApiProperty({ description: "Total completed quiz attempts", example: 18 })
  totalAttempts!: number;

  @ApiProperty({ description: "Total quiz questions answered", example: 180 })
  totalQuestionsAnswered!: number;

  @ApiProperty({ description: "Total quiz questions answered correctly", example: 148 })
  totalCorrectAnswers!: number;

  @ApiProperty({ description: "Overall question-level accuracy (0-100)", example: 82.2 })
  overallAccuracy!: number;

  @ApiProperty({ description: "Average normalized quiz score (0-100)", example: 81.5 })
  averageScore!: number;
}

export class QuestionTypeAccuracyDto {
  @ApiProperty({ enum: QuestionType, example: QuestionType.GRAMMAR })
  questionType!: QuestionType;

  @ApiProperty({ description: "Total questions answered of this type", example: 90 })
  totalAnswered!: number;

  @ApiProperty({ description: "Total correct answers of this type", example: 74 })
  totalCorrect!: number;

  @ApiProperty({ description: "Accuracy percentage (0-100)", example: 82.2 })
  accuracy!: number;
}

export class AnalyticsCategoryBreakdownDto {
  @ApiProperty({ enum: CategoryType, example: CategoryType.GRAMMAR })
  categoryType!: CategoryType;

  @ApiProperty({
    description: "Progress status of the category",
    example: "IN_PROGRESS",
  })
  status!: string;

  @ApiProperty({ description: "Average of best scores across all modules (0-100)", example: 64.5 })
  progressPercent!: number;

  @ApiProperty({ description: "Percentage of modules mastered (0-100)", example: 50 })
  completionPercent!: number;

  @ApiProperty({ description: "Average best score across modules", example: 64.5 })
  averageBestScore!: number;

  @ApiProperty({ example: 10 })
  totalModules!: number;

  @ApiProperty({ example: 6 })
  startedModules!: number;

  @ApiProperty({ example: 5 })
  masteredModules!: number;

  @ApiProperty({ example: 14 })
  quizzesCompleted!: number;
}

export class ModuleFocusItemDto {
  @ApiProperty({ example: "mod-123" })
  moduleId!: string;

  @ApiProperty({ example: "n5-particles-wa-ga" })
  slug!: string;

  @ApiProperty({ example: "Particles: Wa & Ga" })
  name!: string;

  @ApiProperty({ enum: CategoryType, example: CategoryType.GRAMMAR })
  categoryType!: CategoryType;

  @ApiProperty({ example: 55 })
  bestScore!: number;

  @ApiProperty({ example: 48.5 })
  averageScore!: number;

  @ApiProperty({ example: 2 })
  attemptsCompleted!: number;

  @ApiProperty({ example: "IN_PROGRESS" })
  status!: string;
}

export class ModuleFocusDto {
  @ApiProperty({
    description: "Attempted modules with the lowest best scores needing review",
    type: [ModuleFocusItemDto],
  })
  weakestModules!: ModuleFocusItemDto[];

  @ApiProperty({
    description: "Attempted modules with the highest best scores",
    type: [ModuleFocusItemDto],
  })
  strongestModules!: ModuleFocusItemDto[];
}

export class AnalyticsOverviewResponseDto {
  @ApiProperty({ enum: JlptLevel, example: JlptLevel.N5 })
  jlptLevel!: JlptLevel;

  @ApiProperty({
    description: "Overall JLPT readiness score (0-100) across active categories and rapid-fire",
    example: 68.4,
  })
  readinessScore!: number;

  @ApiProperty({ type: AnalyticsQuizSummaryDto })
  quizSummary!: AnalyticsQuizSummaryDto;

  @ApiProperty({
    description: "Question-level accuracy split by GRAMMAR, VOCABULARY, and KANJI",
    type: [QuestionTypeAccuracyDto],
  })
  questionTypeBreakdown!: QuestionTypeAccuracyDto[];

  @ApiProperty({
    description: "Module-level progress summary per category",
    type: [AnalyticsCategoryBreakdownDto],
  })
  categoryBreakdown!: AnalyticsCategoryBreakdownDto[];

  @ApiProperty({ type: ModuleFocusDto })
  moduleFocus!: ModuleFocusDto;
}

/* -------------------------------------------------------------------------- */
/* 2. Trends & Dynamic Pacing Analytics DTOs                                  */
/* -------------------------------------------------------------------------- */

export class ScoreTrendPointDto {
  @ApiProperty({ example: "attempt-123" })
  attemptId!: string;

  @ApiProperty({ example: "2026-04-12T10:30:00.000Z" })
  date!: string;

  @ApiProperty({ example: "N5 Grammar Lesson 1" })
  quizTitle!: string;

  @ApiPropertyOptional({ example: "Particles Basics", nullable: true })
  moduleName!: string | null;

  @ApiPropertyOptional({ enum: CategoryType, example: CategoryType.GRAMMAR, nullable: true })
  categoryType!: CategoryType | null;

  @ApiProperty({ example: 8 })
  score!: number;

  @ApiProperty({ example: 10 })
  totalQuestions!: number;

  @ApiProperty({ example: 80 })
  normalizedScore!: number;
}

export class PacingSummaryDto {
  @ApiProperty({ description: "Number of completed attempts with valid timing data", example: 16 })
  measuredAttempts!: number;

  @ApiPropertyOptional({
    description: "Average seconds spent per question across dynamic quiz sizes",
    example: 18.4,
    nullable: true,
  })
  avgSecPerQuestion!: number | null;

  @ApiPropertyOptional({
    description: "Average budgeted seconds per question from quiz configs",
    example: 30,
    nullable: true,
  })
  avgAllottedSecPerQuestion!: number | null;

  @ApiPropertyOptional({
    description: "Average % of allotted quiz duration used (elapsedSec / durationSec * 100)",
    example: 61.3,
    nullable: true,
  })
  avgTimeUtilizationPercent!: number | null;

  @ApiPropertyOptional({
    description: "Fastest average seconds per question in a single attempt",
    example: 9.5,
    nullable: true,
  })
  fastestSecPerQuestion!: number | null;

  @ApiPropertyOptional({
    description: "Slowest average seconds per question in a single attempt",
    example: 42.1,
    nullable: true,
  })
  slowestSecPerQuestion!: number | null;

  @ApiProperty({
    description: "Pacing classification based on time utilization",
    enum: ["RUSHING", "BALANCED", "THOROUGH", "NO_DATA"],
    example: "BALANCED",
  })
  paceStatus!: "RUSHING" | "BALANCED" | "THOROUGH" | "NO_DATA";
}

export class PacingUtilizationBucketDto {
  @ApiProperty({ example: "50-75%" })
  label!: string;

  @ApiProperty({ example: 50 })
  minPercent!: number;

  @ApiPropertyOptional({ example: 75, nullable: true })
  maxPercent!: number | null;

  @ApiProperty({ description: "Number of attempts in this time-utilization bucket", example: 6 })
  count!: number;

  @ApiPropertyOptional({
    description: "Average normalized score for attempts in this bucket",
    example: 84.5,
    nullable: true,
  })
  avgScore!: number | null;
}

export class PacingSecPerQuestionBucketDto {
  @ApiProperty({ example: "10-20s" })
  label!: string;

  @ApiProperty({ example: 10 })
  minSec!: number;

  @ApiPropertyOptional({ example: 20, nullable: true })
  maxSec!: number | null;

  @ApiProperty({ description: "Number of attempts in this seconds-per-question bucket", example: 7 })
  count!: number;

  @ApiPropertyOptional({
    description: "Average normalized score for attempts in this bucket",
    example: 86.2,
    nullable: true,
  })
  avgScore!: number | null;
}

export class PacingAttemptPointDto {
  @ApiProperty({ example: "attempt-123" })
  attemptId!: string;

  @ApiProperty({ example: "2026-04-12T10:30:00.000Z" })
  date!: string;

  @ApiProperty({ example: "N5 Grammar Lesson 1" })
  quizTitle!: string;

  @ApiPropertyOptional({ enum: CategoryType, example: CategoryType.GRAMMAR, nullable: true })
  categoryType!: CategoryType | null;

  @ApiProperty({ description: "Dynamic question count for this quiz", example: 15 })
  numQuestions!: number;

  @ApiProperty({ description: "Actual elapsed seconds for the attempt", example: 260 })
  elapsedSec!: number;

  @ApiPropertyOptional({
    description: "Configured time limit in seconds (null if untimed)",
    example: 450,
    nullable: true,
  })
  durationSec!: number | null;

  @ApiPropertyOptional({
    description: "Actual seconds spent per question (elapsedSec / numQuestions)",
    example: 17.3,
    nullable: true,
  })
  secPerQuestion!: number | null;

  @ApiPropertyOptional({
    description: "Budgeted seconds per question (durationSec / numQuestions)",
    example: 30,
    nullable: true,
  })
  allottedSecPerQuestion!: number | null;

  @ApiPropertyOptional({
    description: "Percentage of configured quiz duration utilized",
    example: 57.8,
    nullable: true,
  })
  timeUtilizationPercent!: number | null;

  @ApiProperty({ example: 86.7 })
  normalizedScore!: number;
}

export class AnalyticsPacingDto {
  @ApiProperty({ type: PacingSummaryDto })
  summary!: PacingSummaryDto;

  @ApiProperty({
    description:
      "Histogram of quiz attempts bucketed by % of configured quiz duration used (normalized for dynamic quiz configs)",
    type: [PacingUtilizationBucketDto],
  })
  utilizationHistogram!: PacingUtilizationBucketDto[];

  @ApiProperty({
    description:
      "Histogram of quiz attempts bucketed by actual seconds per question (normalized for dynamic question counts)",
    type: [PacingSecPerQuestionBucketDto],
  })
  secPerQuestionHistogram!: PacingSecPerQuestionBucketDto[];

  @ApiProperty({
    description: "Chronological pacing data points per attempt for pacing trend & pace-vs-score graphs",
    type: [PacingAttemptPointDto],
  })
  recentPacing!: PacingAttemptPointDto[];
}

export class AnalyticsTrendsResponseDto {
  @ApiProperty({ enum: JlptLevel, example: JlptLevel.N5 })
  jlptLevel!: JlptLevel;

  @ApiProperty({
    description: "Chronological score progression across recent completed quizzes",
    type: [ScoreTrendPointDto],
  })
  scoreTrend!: ScoreTrendPointDto[];

  @ApiProperty({
    description: "Normalized quiz pacing analytics and histograms for dynamic quiz configurations",
    type: AnalyticsPacingDto,
  })
  pacing!: AnalyticsPacingDto;
}

/* -------------------------------------------------------------------------- */
/* 3. Rapid-Fire Analytics DTOs                                               */
/* -------------------------------------------------------------------------- */

export class RapidFireAnalyticsSummaryDto {
  @ApiProperty({ example: 25 })
  totalLessons!: number;

  @ApiProperty({ example: 12 })
  lessonsPracticed!: number;

  @ApiProperty({ description: "Percentage of lessons practiced (0-100)", example: 48 })
  coveragePercent!: number;

  @ApiProperty({ description: "Total vocabulary words across all lessons in this JLPT level", example: 800 })
  totalWords!: number;

  @ApiProperty({ description: "Total flashcard exposures/answers reviewed", example: 320 })
  totalAnswers!: number;

  @ApiProperty({ example: 14 })
  totalHardWords!: number;

  @ApiProperty({
    description: "Percentage of total vocabulary words in this level currently marked as hard (0-100)",
    example: 3.5,
  })
  hardWordRate!: number;
}

export class RapidFireHardWordDistributionDto {
  @ApiProperty({ description: "Practiced lessons with 0 hard words", example: 5 })
  clean!: number;

  @ApiProperty({ description: "Lessons with 1-3 hard words", example: 5 })
  fewHard!: number;

  @ApiProperty({ description: "Lessons with 4 or more hard words", example: 2 })
  manyHard!: number;

  @ApiProperty({ description: "Lessons not yet practiced and with 0 hard words", example: 13 })
  notPracticed!: number;
}

export class RapidFireLessonAnalyticsItemDto {
  @ApiProperty({ example: "rf-lesson-1" })
  lessonId!: string;

  @ApiProperty({ example: 1 })
  lessonNumber!: number;

  @ApiProperty({ example: "Lesson 1: Greetings & Basics" })
  title!: string;

  @ApiProperty({ example: false })
  isPremium!: boolean;

  @ApiProperty({ example: 40 })
  totalWords!: number;

  @ApiProperty({ example: 40 })
  totalAnswers!: number;

  @ApiProperty({ example: 3 })
  hardWordsCount!: number;

  @ApiProperty({
    description: "Percentage of words in this lesson marked as hard (0-100)",
    example: 7.5,
  })
  hardWordPercent!: number;

  @ApiProperty({
    enum: ["CLEAN", "FEW_HARD", "MANY_HARD", "NOT_PRACTICED"],
    example: "FEW_HARD",
  })
  hardWordTier!: "CLEAN" | "FEW_HARD" | "MANY_HARD" | "NOT_PRACTICED";

  @ApiPropertyOptional({ example: "2026-04-12T08:00:00.000Z", nullable: true })
  lastPracticed!: string | null;
}

export class RapidFireHardWordHotspotDto {
  @ApiProperty({ example: "rf-lesson-3" })
  lessonId!: string;

  @ApiProperty({ example: 3 })
  lessonNumber!: number;

  @ApiProperty({ example: "Lesson 3: Places & Directions" })
  title!: string;

  @ApiProperty({ example: 6 })
  hardWordsCount!: number;

  @ApiProperty({ example: 42 })
  totalWords!: number;

  @ApiProperty({ example: 14.3 })
  hardWordPercent!: number;
}

export class AnalyticsRapidFireResponseDto {
  @ApiProperty({ enum: JlptLevel, example: JlptLevel.N5 })
  jlptLevel!: JlptLevel;

  @ApiProperty({ type: RapidFireAnalyticsSummaryDto })
  summary!: RapidFireAnalyticsSummaryDto;

  @ApiProperty({
    description: "Distribution of lessons grouped by hard-word load",
    type: RapidFireHardWordDistributionDto,
  })
  hardWordDistribution!: RapidFireHardWordDistributionDto;

  @ApiProperty({ type: [RapidFireLessonAnalyticsItemDto] })
  lessonBreakdown!: RapidFireLessonAnalyticsItemDto[];

  @ApiProperty({
    description: "Top lessons with the highest number of bookmarked hard words",
    type: [RapidFireHardWordHotspotDto],
  })
  hardWordHotspots!: RapidFireHardWordHotspotDto[];
}

/* -------------------------------------------------------------------------- */
/* 4. Leaderboard Analytics DTOs                                              */
/* -------------------------------------------------------------------------- */

export class LeaderboardCategoryStandingDto {
  @ApiProperty({
    enum: ["GLOBAL", "GRAMMAR", "VOCABULARY", "LISTENING"],
    example: "GRAMMAR",
  })
  category!: "GLOBAL" | "GRAMMAR" | "VOCABULARY" | "LISTENING";

  @ApiPropertyOptional({ example: 12, nullable: true })
  userRank!: number | null;

  @ApiProperty({ example: 85 })
  totalUsers!: number;

  @ApiPropertyOptional({
    description: "Top percentile (e.g. 14.1 means Top 14.1%)",
    example: 14.1,
    nullable: true,
  })
  percentile!: number | null;

  @ApiPropertyOptional({ example: 84.5, nullable: true })
  userAvgScore!: number | null;

  @ApiProperty({ example: 9 })
  userAttempts!: number;

  @ApiProperty({ description: "Average score of all ranked learners in this category", example: 68.2 })
  platformAvgScore!: number;

  @ApiProperty({ description: "Average score of the Top 10 learners in this category", example: 91.4 })
  top10AvgScore!: number;

  @ApiPropertyOptional({
    description: "Score points needed to overtake the user immediately ahead",
    example: 1.8,
    nullable: true,
  })
  pointsToNextRank!: number | null;

  @ApiPropertyOptional({
    description: "Score points needed to enter the Top 10 (0 if already in Top 10)",
    example: 4.2,
    nullable: true,
  })
  pointsToTop10!: number | null;
}

export class ScoreDistributionBucketDto {
  @ApiProperty({ example: "80-100" })
  range!: string;

  @ApiProperty({ example: 80 })
  minScore!: number;

  @ApiProperty({ example: 100 })
  maxScore!: number;

  @ApiProperty({ description: "Number of ranked learners in this score bucket", example: 24 })
  userCount!: number;

  @ApiProperty({ description: "Whether the current user falls in this bucket", example: true })
  isUserBucket!: boolean;
}

export class AnalyticsLeaderboardResponseDto {
  @ApiProperty({
    description: "JLPT level filter applied ('N5', 'N4', or 'ALL')",
    example: "N5",
  })
  jlptLevel!: string;

  @ApiProperty({
    description: "User standing and peer benchmarks across Global, Grammar, Vocabulary, and Listening",
    type: [LeaderboardCategoryStandingDto],
  })
  categories!: LeaderboardCategoryStandingDto[];

  @ApiProperty({
    description: "Global score distribution histogram highlighting the user's score bucket",
    type: [ScoreDistributionBucketDto],
  })
  scoreDistribution!: ScoreDistributionBucketDto[];
}
