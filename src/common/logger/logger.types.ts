export enum LogLevel {
  ERROR = "ERROR",
  WARN = "WARN",
  SYSTEM = "SYSTEM",
  INFO = "INFO",
  DEBUG = "DEBUG",
}

export type LogLevelString = "ERROR" | "WARN" | "SYSTEM" | "INFO" | "DEBUG";

export interface RequestStore {
  requestId: string;
  userId?: string;
  startTime?: number;
}
