import { forwardRef, Inject, Injectable, Logger } from "@nestjs/common";
import { CacheService } from "src/common/services/cache.service";
import { DatabaseService } from "src/database/database.service";
import { LeaderboardGateway } from "./leaderboard.gateway";

interface CoreLeaderboardData {
  top10: Array<{
    userId: string;
    name?: string | null;
    picture?: string | null;
    avgScore: number;
    attempts: number;
  }>;
  totalUsers: number;
  userRanks: Record<
    string,
    {
      rank: number;
      avgScore: number;
      attempts: number;
      name?: string | null;
      picture?: string | null;
    }
  >;
}

@Injectable()
export class LeaderboardService {
  private logger = new Logger("LeaderboardService");

  constructor(
    private readonly databaseService: DatabaseService,
    private readonly cache: CacheService,

    @Inject(forwardRef(() => LeaderboardGateway))
    private readonly gateway: LeaderboardGateway,
  ) {}

  // ============================
  // CORE BUILDER (REUSABLE)
  // ============================
  private async getOrBuildCoreLeaderboard(
    coreCacheKey: string,
    where: any,
  ): Promise<CoreLeaderboardData> {
    const cached = await this.cache.get<CoreLeaderboardData>(coreCacheKey);
    if (cached) {
      return cached;
    }

    const data = await this.databaseService.userAttempt.groupBy({
      by: ["userId"],
      where,
      _avg: { normalizedScore: true },
      _count: { normalizedScore: true },
    });

    const filtered = data.filter((d) => d._count.normalizedScore >= 1);

    filtered.sort((a, b) => {
      if (b._avg.normalizedScore !== a._avg.normalizedScore) {
        return (b._avg.normalizedScore ?? 0) - (a._avg.normalizedScore ?? 0);
      }
      return b._count.normalizedScore - a._count.normalizedScore;
    });

    const top = filtered.slice(0, 10);
    const topUserIds = top.map((d) => d.userId);

    const topUsers =
      topUserIds.length > 0
        ? await this.databaseService.user.findMany({
            where: { id: { in: topUserIds } },
            select: { id: true, fullName: true, picture: true },
          })
        : [];

    const formattedTop = top.map((entry) => {
      const user = topUsers.find((u) => u.id === entry.userId);

      return {
        userId: entry.userId,
        name: user?.fullName ?? null,
        picture: user?.picture ?? null,
        avgScore: parseFloat((entry._avg.normalizedScore ?? 0).toFixed(2)),
        attempts: entry._count.normalizedScore,
      };
    });

    const userRanks: CoreLeaderboardData["userRanks"] = {};
    for (let i = 0; i < filtered.length; i++) {
      const entry = filtered[i];
      userRanks[entry.userId] = {
        rank: i + 1,
        avgScore: parseFloat((entry._avg.normalizedScore ?? 0).toFixed(2)),
        attempts: entry._count.normalizedScore,
      };
    }

    for (const item of formattedTop) {
      if (userRanks[item.userId]) {
        userRanks[item.userId].name = item.name;
        userRanks[item.userId].picture = item.picture;
      }
    }

    const coreResult: CoreLeaderboardData = {
      top10: formattedTop,
      totalUsers: filtered.length,
      userRanks,
    };

    await this.cache.set(coreCacheKey, coreResult, 60);
    return coreResult;
  }

  private async buildLeaderboard(
    coreCacheKey: string,
    where: any,
    userId?: string,
  ) {
    const core = await this.getOrBuildCoreLeaderboard(coreCacheKey, where);

    let currentUserRank: any = null;

    if (userId && core.userRanks[userId]) {
      const rankInfo = core.userRanks[userId];

      let name = rankInfo.name;
      let picture = rankInfo.picture;

      // If user is not in top 10, their name/picture wasn't fetched yet
      if (name === undefined) {
        const user = await this.databaseService.user.findUnique({
          where: { id: userId },
          select: { fullName: true, picture: true },
        });
        name = user?.fullName ?? null;
        picture = user?.picture ?? null;

        // Cache back user details for this user in rankInfo
        rankInfo.name = name;
        rankInfo.picture = picture;
      }

      currentUserRank = {
        userId,
        name,
        picture,
        avgScore: rankInfo.avgScore,
        attempts: rankInfo.attempts,
        rank: rankInfo.rank,
      };
    }

    return {
      top10: core.top10,
      currentUserRank,
      totalUsers: core.totalUsers,
    };
  }

  private buildWhereCondition(jlptLevel?: string): any {
    const where: any = {
      status: "COMPLETED",
      normalizedScore: { not: null },
    };

    if (jlptLevel) {
      const normalized = jlptLevel.toUpperCase();
      where.quiz = { jlptLevel: normalized };
    }

    return where;
  }

  // =============================
  // GLOBAL LEADERBOARD
  // ============================
  async getGlobalLeaderboard(userId?: string, jlptLevel?: string) {
    const baseWhere = this.buildWhereCondition(jlptLevel);
    const coreCacheKey = `leaderboard:global:${jlptLevel || "all"}`;
    return this.buildLeaderboard(coreCacheKey, baseWhere, userId);
  }

  // ============================
  // MODULE LEADERBOARD
  // ============================
  async getModuleLeaderboard(moduleId: string, userId?: string) {
    const where = {
      status: "COMPLETED",
      normalizedScore: { not: null },
      quiz: { moduleId },
    };
    const coreCacheKey = `leaderboard:module:${moduleId}`;
    return this.buildLeaderboard(coreCacheKey, where, userId);
  }

  // ============================
  // CATEGORY LEADERBOARD
  // ============================
  async getCategoryLeaderboard(
    category: string,
    userId?: string,
    jlptLevel?: string,
  ) {
    const baseWhere = this.buildWhereCondition(jlptLevel);
    const where = {
      ...baseWhere,
      quiz: {
        ...baseWhere.quiz,
        module: {
          categoryType: category as any,
        },
      },
    };
    const coreCacheKey = `leaderboard:category:${category}:${jlptLevel || "all"}`;
    return this.buildLeaderboard(coreCacheKey, where, userId);
  }

  // ============================
  // ALL CATEGORIES COMBINED
  // ============================
  async getCategorizedLeaderboard(userId?: string, jlptLevel?: string) {
    const [globalProgram, grammar, vocabulary, listening] = await Promise.all([
      this.getGlobalLeaderboard(userId, jlptLevel),
      this.getCategoryLeaderboard("GRAMMAR", userId, jlptLevel),
      this.getCategoryLeaderboard("VOCABULARY", userId, jlptLevel),
      this.getCategoryLeaderboard("LISTENING", userId, jlptLevel),
    ]);

    return {
      globalProgram,
      grammar,
      vocabulary,
      listening,
    };
  }

  // ============================
  // USER LEADERBOARD ANALYTICS
  // ============================
  private buildCategoryAnalytics(
    category: "GLOBAL" | "GRAMMAR" | "VOCABULARY" | "LISTENING",
    core: CoreLeaderboardData,
    userId: string,
  ) {
    const round = (n: number, p = 1) => Number(n.toFixed(p));
    const entries = Object.values(core.userRanks);
    const totalUsers = core.totalUsers;
    const userInfo = core.userRanks[userId] ?? null;

    const platformAvgScore =
      entries.length > 0
        ? round(
            entries.reduce((sum, e) => sum + e.avgScore, 0) / entries.length,
          )
        : 0;

    const top10AvgScore =
      core.top10.length > 0
        ? round(
            core.top10.reduce((sum, e) => sum + e.avgScore, 0) /
              core.top10.length,
          )
        : 0;

    let pointsToNextRank: number | null = null;
    let pointsToTop10: number | null = null;

    if (userInfo) {
      if (userInfo.rank === 1) {
        pointsToNextRank = 0;
      } else {
        const nextAhead = entries.find((e) => e.rank === userInfo.rank - 1);
        if (nextAhead) {
          pointsToNextRank = round(
            Math.max(0, nextAhead.avgScore - userInfo.avgScore),
            2,
          );
        }
      }

      if (userInfo.rank <= 10) {
        pointsToTop10 = 0;
      } else if (core.top10.length >= 10) {
        const tenthScore = core.top10[9].avgScore;
        pointsToTop10 = round(Math.max(0, tenthScore - userInfo.avgScore), 2);
      }
    }

    return {
      category,
      userRank: userInfo?.rank ?? null,
      totalUsers,
      percentile:
        userInfo && totalUsers > 0
          ? round((userInfo.rank / totalUsers) * 100, 1)
          : null,
      userAvgScore: userInfo ? round(userInfo.avgScore, 1) : null,
      userAttempts: userInfo?.attempts ?? 0,
      platformAvgScore,
      top10AvgScore,
      pointsToNextRank,
      pointsToTop10,
    };
  }

  async getUserLeaderboardAnalytics(userId: string, jlptLevel?: string) {
    const normalizedLevel = jlptLevel ? jlptLevel.toUpperCase() : undefined;
    const baseWhere = this.buildWhereCondition(normalizedLevel);
    const levelKey = normalizedLevel || "all";

    const [globalCore, grammarCore, vocabCore, listeningCore] =
      await Promise.all([
        this.getOrBuildCoreLeaderboard(
          `leaderboard:global:${levelKey}`,
          baseWhere,
        ),
        this.getOrBuildCoreLeaderboard(
          `leaderboard:category:GRAMMAR:${levelKey}`,
          {
            ...baseWhere,
            quiz: { ...baseWhere.quiz, module: { categoryType: "GRAMMAR" } },
          },
        ),
        this.getOrBuildCoreLeaderboard(
          `leaderboard:category:VOCABULARY:${levelKey}`,
          {
            ...baseWhere,
            quiz: {
              ...baseWhere.quiz,
              module: { categoryType: "VOCABULARY" },
            },
          },
        ),
        this.getOrBuildCoreLeaderboard(
          `leaderboard:category:LISTENING:${levelKey}`,
          {
            ...baseWhere,
            quiz: { ...baseWhere.quiz, module: { categoryType: "LISTENING" } },
          },
        ),
      ]);

    const categories = [
      this.buildCategoryAnalytics("GLOBAL", globalCore, userId),
      this.buildCategoryAnalytics("GRAMMAR", grammarCore, userId),
      this.buildCategoryAnalytics("VOCABULARY", vocabCore, userId),
      this.buildCategoryAnalytics("LISTENING", listeningCore, userId),
    ];

    const buckets = [
      { range: "0-20", minScore: 0, maxScore: 20, userCount: 0, isUserBucket: false },
      { range: "20-40", minScore: 20, maxScore: 40, userCount: 0, isUserBucket: false },
      { range: "40-60", minScore: 40, maxScore: 60, userCount: 0, isUserBucket: false },
      { range: "60-80", minScore: 60, maxScore: 80, userCount: 0, isUserBucket: false },
      { range: "80-100", minScore: 80, maxScore: 100, userCount: 0, isUserBucket: false },
    ];

    const getBucketIndex = (score: number) => {
      if (score < 20) return 0;
      if (score < 40) return 1;
      if (score < 60) return 2;
      if (score < 80) return 3;
      return 4;
    };

    for (const entry of Object.values(globalCore.userRanks)) {
      buckets[getBucketIndex(entry.avgScore)].userCount++;
    }

    const userGlobal = globalCore.userRanks[userId];
    if (userGlobal) {
      buckets[getBucketIndex(userGlobal.avgScore)].isUserBucket = true;
    }

    return {
      jlptLevel: normalizedLevel ?? "ALL",
      categories,
      scoreDistribution: buckets,
    };
  }

  // ============================
  // CACHE INVALIDATION & BROADCAST
  // ============================

  /**
   * Call this after a quiz attempt is submitted to invalidate cache
   * and broadcast updates to all connected clients
   */
  async onAttemptCompleted(
    userId?: string | null,
    moduleId?: string | null,
    jlptLevel?: string,
  ) {
    await this.cache.invalidatePattern(`leaderboard:`);

    try {
      // Pre-warm the shared core leaderboard cache with 1 single calculation
      await this.getCategorizedLeaderboard(undefined, jlptLevel);

      // Now broadcast to all connected clients (all sockets read from memory/Redis in O(1))
      this.gateway.broadcastUpdate();
    } catch (error) {
      this.logger.error(`Broadcast error: ${error}`);
    }
  }
}
