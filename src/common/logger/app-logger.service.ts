import { Injectable, LoggerService, Optional } from "@nestjs/common";
import { LogLevel } from "./logger.types";
import { RequestContext } from "./request-context";

const LOG_LEVEL_PRIORITY: Record<LogLevel, number> = {
  [LogLevel.ERROR]: 1,
  [LogLevel.WARN]: 2,
  [LogLevel.SYSTEM]: 3,
  [LogLevel.INFO]: 4,
  [LogLevel.DEBUG]: 5,
};

const ANSI_COLORS = {
  reset: "\x1b[0m",
  dim: "\x1b[2m",
  bold: "\x1b[1m",
  red: "\x1b[31m",
  yellow: "\x1b[33m",
  magenta: "\x1b[35m",
  green: "\x1b[32m",
  cyan: "\x1b[36m",
  gray: "\x1b[90m",
};

@Injectable()
export class AppLoggerService implements LoggerService {
  private defaultContext: string;

  constructor(@Optional() context?: string) {
    this.defaultContext = context || "App";
  }

  setContext(context: string): void {
    this.defaultContext = context;
  }

  private getConfiguredLevel(): LogLevel {
    const rawLevel = process.env.LOG_LEVEL?.trim().toUpperCase();
    if (rawLevel && rawLevel in LOG_LEVEL_PRIORITY) {
      return rawLevel as LogLevel;
    }

    if (process.env.NODE_ENV === "development") {
      return LogLevel.DEBUG;
    }

    return LogLevel.INFO;
  }

  private isLevelEnabled(level: LogLevel): boolean {
    const configuredLevel = this.getConfiguredLevel();
    return LOG_LEVEL_PRIORITY[level] <= LOG_LEVEL_PRIORITY[configuredLevel];
  }

  private isColorEnabled(): boolean {
    if (process.env.LOG_FORMAT === "json" || process.env.NO_COLOR) {
      return false;
    }
    // Respect non-TTY or explicitly disabled colors
    if (process.stdout && !process.stdout.isTTY && !process.env.FORCE_COLOR) {
      return false;
    }
    return true;
  }

  private formatTimestamp(date: Date = new Date()): string {
    const pad = (n: number, z = 2) => String(n).padStart(z, "0");
    const yyyy = date.getFullYear();
    const mm = pad(date.getMonth() + 1);
    const dd = pad(date.getDate());
    const hh = pad(date.getHours());
    const min = pad(date.getMinutes());
    const ss = pad(date.getSeconds());
    const ms = pad(date.getMilliseconds(), 3);
    return `${yyyy}-${mm}-${dd} ${hh}:${min}:${ss}.${ms}`;
  }

  private formatLevelBadge(level: LogLevel, useColor: boolean): string {
    const label = level.padEnd(6, " ");
    if (!useColor) {
      return `[${label}]`;
    }

    switch (level) {
      case LogLevel.ERROR:
        return `${ANSI_COLORS.red}${ANSI_COLORS.bold}[${label}]${ANSI_COLORS.reset}`;
      case LogLevel.WARN:
        return `${ANSI_COLORS.yellow}${ANSI_COLORS.bold}[${label}]${ANSI_COLORS.reset}`;
      case LogLevel.SYSTEM:
        return `${ANSI_COLORS.magenta}${ANSI_COLORS.bold}[${label}]${ANSI_COLORS.reset}`;
      case LogLevel.INFO:
        return `${ANSI_COLORS.green}${ANSI_COLORS.bold}[${label}]${ANSI_COLORS.reset}`;
      case LogLevel.DEBUG:
        return `${ANSI_COLORS.cyan}${ANSI_COLORS.bold}[${label}]${ANSI_COLORS.reset}`;
      default:
        return `[${label}]`;
    }
  }

  private formatMessage(message: any): string {
    if (message instanceof Error) {
      return message.message;
    }
    if (typeof message === "object" && message !== null) {
      try {
        return JSON.stringify(message, null, 2);
      } catch {
        return "[Unserializable Object]";
      }
    }
    return String(message);
  }

  private writeLog(
    level: LogLevel,
    message: any,
    context?: string,
    meta?: any,
    stack?: string,
  ): void {
    if (!this.isLevelEnabled(level)) {
      return;
    }

    const effectiveContext = context || this.defaultContext;
    const requestId = RequestContext.getRequestId();
    const timestamp = new Date();

    if (process.env.LOG_FORMAT === "json") {
      const logObject: Record<string, any> = {
        timestamp: timestamp.toISOString(),
        level,
        context: effectiveContext,
        message: message instanceof Error ? message.message : message,
      };

      if (requestId) {
        logObject.requestId = requestId;
      }
      if (meta !== undefined) {
        logObject.meta = meta;
      }
      if (stack) {
        logObject.stack = stack;
      } else if (message instanceof Error && message.stack) {
        logObject.stack = message.stack;
      }

      const output = JSON.stringify(logObject);
      if (level === LogLevel.ERROR) {
        process.stderr.write(`${output}\n`);
      } else {
        process.stdout.write(`${output}\n`);
      }
      return;
    }

    const useColor = this.isColorEnabled();
    const tsStr = useColor
      ? `${ANSI_COLORS.gray}[${this.formatTimestamp(timestamp)}]${ANSI_COLORS.reset}`
      : `[${this.formatTimestamp(timestamp)}]`;

    const badge = this.formatLevelBadge(level, useColor);

    const ctxStr = useColor
      ? `${ANSI_COLORS.yellow}[${effectiveContext}]${ANSI_COLORS.reset}`
      : `[${effectiveContext}]`;

    const reqStr = requestId
      ? useColor
        ? `${ANSI_COLORS.cyan}[${requestId}]${ANSI_COLORS.reset}`
        : `[${requestId}]`
      : "";

    const formattedMsg = this.formatMessage(message);
    const prefix = [tsStr, badge, ctxStr, reqStr].filter(Boolean).join(" ");
    let line = `${prefix} ${formattedMsg}`;

    if (meta !== undefined && meta !== null) {
      try {
        const metaStr =
          typeof meta === "object" ? JSON.stringify(meta, null, 2) : String(meta);
        line += `\n${metaStr}`;
      } catch {
        line += `\n[Meta serialization failed]`;
      }
    }

    const effectiveStack =
      stack || (message instanceof Error ? message.stack : undefined);
    if (effectiveStack) {
      const stackColor = useColor ? ANSI_COLORS.red : "";
      const resetColor = useColor ? ANSI_COLORS.reset : "";
      line += `\n${stackColor}${effectiveStack}${resetColor}`;
    }

    if (level === LogLevel.ERROR) {
      process.stderr.write(`${line}\n`);
    } else {
      process.stdout.write(`${line}\n`);
    }
  }

  // --- Taxonomy Methods ---

  system(message: any, context?: string, meta?: any): void {
    this.writeLog(LogLevel.SYSTEM, message, context, meta);
  }

  info(message: any, context?: string, meta?: any): void {
    this.writeLog(LogLevel.INFO, message, context, meta);
  }

  warn(message: any, context?: string, meta?: any): void {
    this.writeLog(LogLevel.WARN, message, context, meta);
  }

  error(
    message: any,
    traceOrContext?: string,
    context?: string,
    meta?: any,
  ): void {
    let stack: string | undefined;
    let effectiveContext = context;

    if (traceOrContext) {
      if (
        traceOrContext.includes("\n") ||
        traceOrContext.includes("Error:") ||
        traceOrContext.includes("    at ")
      ) {
        stack = traceOrContext;
      } else if (!effectiveContext) {
        effectiveContext = traceOrContext;
      }
    }

    this.writeLog(LogLevel.ERROR, message, effectiveContext, meta, stack);
  }

  debug(message: any, context?: string, meta?: any): void {
    this.writeLog(LogLevel.DEBUG, message, context, meta);
  }

  // --- NestJS LoggerService Compatibility Aliases ---

  log(message: any, ...optionalParams: any[]): void {
    const { context, meta } = this.extractParams(optionalParams);
    this.info(message, context, meta);
  }

  verbose(message: any, ...optionalParams: any[]): void {
    const { context, meta } = this.extractParams(optionalParams);
    this.debug(message, context, meta);
  }

  private extractParams(optionalParams: any[]): {
    context?: string;
    meta?: any;
  } {
    if (!optionalParams || optionalParams.length === 0) {
      return {};
    }
    if (typeof optionalParams[0] === "string") {
      return {
        context: optionalParams[0],
        meta: optionalParams.length > 1 ? optionalParams[1] : undefined,
      };
    }
    return {
      meta: optionalParams[0],
      context:
        typeof optionalParams[1] === "string" ? optionalParams[1] : undefined,
    };
  }
}
