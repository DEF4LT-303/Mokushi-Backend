import { ApiProperty } from "@nestjs/swagger";

export class ActivityDetailsDto {
  @ApiProperty({
    description: "Number of completed quiz attempts on this date",
    example: 3,
  })
  quizzes!: number;

  @ApiProperty({
    description: "Number of rapid-fire practice sessions on this date",
    example: 1,
  })
  rapidFire!: number;

  @ApiProperty({
    description: "Number of hard words added on this date",
    example: 2,
  })
  hardWords!: number;
}

export class ActivityDayDto {
  @ApiProperty({
    description: "Date in YYYY-MM-DD format",
    example: "2026-03-12",
  })
  date!: string;

  @ApiProperty({
    description: "Total activities (quizzes + rapid-fire) on this date",
    example: 4,
  })
  count!: number;

  @ApiProperty({
    description:
      "Activity intensity level (0-4) calculated dynamically by quartile",
    example: 2,
  })
  level!: number;

  @ApiProperty({
    description: "Number of hard words added on this date",
    example: 2,
  })
  hardWordsCount!: number;

  @ApiProperty({
    description: "Breakdown of activity components on this date",
    type: ActivityDetailsDto,
  })
  details!: ActivityDetailsDto;
}

export class ActivityGridResponseDto {
  @ApiProperty({
    description: "Total activities across the entire date range",
    example: 142,
  })
  totalActivities!: number;

  @ApiProperty({
    description: "Total quizzes completed across the date range",
    example: 118,
  })
  totalQuizzes!: number;

  @ApiProperty({
    description: "Total rapid-fire practice sessions across the date range",
    example: 24,
  })
  totalRapidFire!: number;

  @ApiProperty({
    description: "Total hard words added across the date range",
    example: 15,
  })
  totalHardWords!: number;

  @ApiProperty({
    description: "Number of days with at least one activity",
    example: 48,
  })
  activeDays!: number;

  @ApiProperty({
    description:
      "Current consecutive active days ending today (or yesterday)",
    example: 5,
  })
  currentStreak!: number;

  @ApiProperty({
    description: "Longest consecutive active days streak",
    example: 14,
  })
  longestStreak!: number;

  @ApiProperty({
    description: "Start date of the grid (YYYY-MM-DD)",
    example: "2026-01-01",
  })
  startDate!: string;

  @ApiProperty({
    description: "End date of the grid (YYYY-MM-DD)",
    example: "2026-12-31",
  })
  endDate!: string;

  @ApiProperty({
    description: "List of daily activity records covering every day in the range",
    type: [ActivityDayDto],
  })
  activities!: ActivityDayDto[];
}
