import { Injectable } from "@nestjs/common";
import { existsSync, readFileSync } from "fs";
import { dirname, join } from "path";

export interface AppVersionInfo {
  /** Semver from package.json, the single source of truth. */
  version: string;
  /** Short git SHA, injected by CI/deploy via APP_COMMIT_SHA (optional). */
  commit: string | null;
  /** ISO timestamp of the build, injected via APP_BUILD_TIME (optional). */
  builtAt: string | null;
  environment: string;
}

@Injectable()
export class VersionService {
  private readonly info: AppVersionInfo;

  constructor() {
    this.info = {
      version: this.readPackageVersion(),
      commit: process.env.APP_COMMIT_SHA?.trim().slice(0, 7) || null,
      builtAt: process.env.APP_BUILD_TIME?.trim() || null,
      environment: process.env.NODE_ENV ?? "development",
    };
  }

  getVersion(): AppVersionInfo {
    return this.info;
  }

  /** Walks up from this file (works for both src/ and dist/) to find package.json. */
  private readPackageVersion(): string {
    const starts = [__dirname, process.cwd()];
    for (const start of starts) {
      let dir = start;
      for (let i = 0; i < 6; i++) {
        const file = join(dir, "package.json");
        if (existsSync(file)) {
          try {
            const pkg = JSON.parse(readFileSync(file, "utf8"));
            if (pkg?.version) return String(pkg.version);
          } catch {
            /* try next candidate */
          }
        }
        const parent = dirname(dir);
        if (parent === dir) break;
        dir = parent;
      }
    }
    return "0.0.0";
  }
}
