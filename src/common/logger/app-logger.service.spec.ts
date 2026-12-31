import { AppLoggerService } from "./app-logger.service";
import { LogLevel } from "./logger.types";
import { RequestContext } from "./request-context";

describe("AppLoggerService", () => {
  let logger: AppLoggerService;
  let stdoutSpy: jest.SpyInstance;
  let stderrSpy: jest.SpyInstance;
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv };
    delete process.env.LOG_LEVEL;
    delete process.env.LOG_FORMAT;
    process.env.NO_COLOR = "true";

    stdoutSpy = jest.spyOn(process.stdout, "write").mockImplementation(() => true);
    stderrSpy = jest.spyOn(process.stderr, "write").mockImplementation(() => true);

    logger = new AppLoggerService("TestContext");
  });

  afterEach(() => {
    process.env = originalEnv;
    stdoutSpy.mockRestore();
    stderrSpy.mockRestore();
  });

  it("should be defined", () => {
    expect(logger).toBeDefined();
  });

  it("should log SYSTEM messages to stdout with [SYSTEM] tag", () => {
    logger.system("Reconciliation job completed");

    expect(stdoutSpy).toHaveBeenCalledTimes(1);
    const output = stdoutSpy.mock.calls[0][0];
    expect(output).toContain("[SYSTEM]");
    expect(output).toContain("[TestContext]");
    expect(output).toContain("Reconciliation job completed");
  });

  it("should log INFO messages to stdout with [INFO  ] tag", () => {
    logger.info("Server started");

    expect(stdoutSpy).toHaveBeenCalledTimes(1);
    const output = stdoutSpy.mock.calls[0][0];
    expect(output).toContain("[INFO  ]");
    expect(output).toContain("Server started");
  });

  it("should support log() as alias for info()", () => {
    logger.log("Alias message", "CustomContext");

    expect(stdoutSpy).toHaveBeenCalledTimes(1);
    const output = stdoutSpy.mock.calls[0][0];
    expect(output).toContain("[INFO  ]");
    expect(output).toContain("[CustomContext]");
    expect(output).toContain("Alias message");
  });

  it("should log WARN messages to stdout with [WARN  ] tag", () => {
    logger.warn("Slow query detected");

    expect(stdoutSpy).toHaveBeenCalledTimes(1);
    const output = stdoutSpy.mock.calls[0][0];
    expect(output).toContain("[WARN  ]");
    expect(output).toContain("Slow query detected");
  });

  it("should log ERROR messages to stderr with [ERROR ] tag and stack trace", () => {
    const error = new Error("Database query failed");
    logger.error("Operation failed", error.stack);

    expect(stderrSpy).toHaveBeenCalledTimes(1);
    const output = stderrSpy.mock.calls[0][0];
    expect(output).toContain("[ERROR ]");
    expect(output).toContain("Operation failed");
    expect(output).toContain("Database query failed");
  });

  it("should log DEBUG messages when LOG_LEVEL is DEBUG", () => {
    process.env.LOG_LEVEL = "DEBUG";
    logger.debug("Detailed debug payload");

    expect(stdoutSpy).toHaveBeenCalledTimes(1);
    const output = stdoutSpy.mock.calls[0][0];
    expect(output).toContain("[DEBUG ]");
    expect(output).toContain("Detailed debug payload");
  });

  it("should suppress DEBUG and INFO messages when LOG_LEVEL is SYSTEM", () => {
    process.env.LOG_LEVEL = "SYSTEM";

    logger.debug("Should not appear");
    logger.info("Should not appear");
    expect(stdoutSpy).not.toHaveBeenCalled();

    logger.system("System message should appear");
    expect(stdoutSpy).toHaveBeenCalledTimes(1);
    expect(stdoutSpy.mock.calls[0][0]).toContain("[SYSTEM]");

    logger.warn("Warn message should appear");
    expect(stdoutSpy).toHaveBeenCalledTimes(2);

    logger.error("Error message should appear");
    expect(stderrSpy).toHaveBeenCalledTimes(1);
  });

  it("should suppress all messages except ERROR when LOG_LEVEL is ERROR", () => {
    process.env.LOG_LEVEL = "ERROR";

    logger.debug("hidden");
    logger.info("hidden");
    logger.system("hidden");
    logger.warn("hidden");
    expect(stdoutSpy).not.toHaveBeenCalled();

    logger.error("critical error");
    expect(stderrSpy).toHaveBeenCalledTimes(1);
  });

  it("should include requestId when running inside RequestContext", () => {
    RequestContext.run({ requestId: "req-test-1234" }, () => {
      logger.info("Request scoped log");
    });

    expect(stdoutSpy).toHaveBeenCalledTimes(1);
    const output = stdoutSpy.mock.calls[0][0];
    expect(output).toContain("[req-test-1234]");
    expect(output).toContain("Request scoped log");
  });

  it("should output valid JSON when LOG_FORMAT is json", () => {
    process.env.LOG_FORMAT = "json";

    RequestContext.run({ requestId: "req-json-5678" }, () => {
      logger.system("JSON system event", "JobWorker", { recordsProcessed: 42 });
    });

    expect(stdoutSpy).toHaveBeenCalledTimes(1);
    const raw = stdoutSpy.mock.calls[0][0].trim();
    const parsed = JSON.parse(raw);

    expect(parsed.level).toBe(LogLevel.SYSTEM);
    expect(parsed.context).toBe("JobWorker");
    expect(parsed.requestId).toBe("req-json-5678");
    expect(parsed.message).toBe("JSON system event");
    expect(parsed.meta).toEqual({ recordsProcessed: 42 });
    expect(parsed.timestamp).toBeDefined();
  });
});
