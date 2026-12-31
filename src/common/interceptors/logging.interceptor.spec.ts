import { CallHandler, ExecutionContext } from "@nestjs/common";
import { of, throwError } from "rxjs";
import { LoggingInterceptor } from "./logging.interceptor";
import { AppLoggerService } from "../logger/app-logger.service";

describe("LoggingInterceptor", () => {
  let interceptor: LoggingInterceptor;
  let mockLogger: jest.Mocked<AppLoggerService>;

  beforeEach(() => {
    mockLogger = {
      info: jest.fn(),
      warn: jest.fn(),
      error: jest.fn(),
      system: jest.fn(),
      debug: jest.fn(),
      log: jest.fn(),
      verbose: jest.fn(),
      setContext: jest.fn(),
    } as unknown as jest.Mocked<AppLoggerService>;

    interceptor = new LoggingInterceptor(mockLogger);
  });

  const createMockContext = (
    statusCode = 200,
    method = "GET",
    url = "/api/test",
  ): ExecutionContext => {
    return {
      getType: () => "http",
      switchToHttp: () => ({
        getRequest: () => ({
          method,
          url,
          originalUrl: url,
          headers: {},
          ip: "127.0.0.1",
          user: { id: "user_123" },
        }),
        getResponse: () => ({
          statusCode,
        }),
      }),
    } as unknown as ExecutionContext;
  };

  it("should be defined", () => {
    expect(interceptor).toBeDefined();
  });

  it("should log successful requests (< 400) as INFO", (done) => {
    const context = createMockContext(200, "GET", "/api/module/n5");
    const next: CallHandler = {
      handle: () => of({ success: true }),
    };

    interceptor.intercept(context, next).subscribe({
      next: () => {
        expect(mockLogger.info).toHaveBeenCalledWith(
          expect.stringContaining("[GET] /api/module/n5 -> 200"),
        );
        expect(mockLogger.info).toHaveBeenCalledWith(
          expect.stringContaining("(user: user_123)"),
        );
        expect(mockLogger.warn).not.toHaveBeenCalled();
        expect(mockLogger.error).not.toHaveBeenCalled();
        done();
      },
    });
  });

  it("should log client error requests (4xx) as WARN", (done) => {
    const context = createMockContext(404, "GET", "/api/unknown");
    const next: CallHandler = {
      handle: () => of(null),
    };

    interceptor.intercept(context, next).subscribe({
      next: () => {
        expect(mockLogger.warn).toHaveBeenCalledWith(
          expect.stringContaining("[GET] /api/unknown -> 404"),
        );
        expect(mockLogger.info).not.toHaveBeenCalled();
        expect(mockLogger.error).not.toHaveBeenCalled();
        done();
      },
    });
  });

  it("should log server error requests (5xx) as ERROR", (done) => {
    const context = createMockContext(500, "POST", "/api/payments/initiate");
    const next: CallHandler = {
      handle: () => of(null),
    };

    interceptor.intercept(context, next).subscribe({
      next: () => {
        expect(mockLogger.error).toHaveBeenCalledWith(
          expect.stringContaining("[POST] /api/payments/initiate -> 500"),
        );
        expect(mockLogger.info).not.toHaveBeenCalled();
        done();
      },
    });
  });

  it("should catch and log thrown errors through catchError", (done) => {
    const context = createMockContext(500, "GET", "/api/fail");
    const error = { status: 500, message: "Gateway error", stack: "Error stack" };
    const next: CallHandler = {
      handle: () => throwError(() => error),
    };

    interceptor.intercept(context, next).subscribe({
      error: (err) => {
        expect(err).toBe(error);
        expect(mockLogger.error).toHaveBeenCalledWith(
          expect.stringContaining("[GET] /api/fail -> 500"),
          "Error stack",
        );
        done();
      },
    });
  });

  it("should bypass non-HTTP execution contexts", (done) => {
    const nonHttpContext = {
      getType: () => "ws",
    } as unknown as ExecutionContext;

    const next: CallHandler = {
      handle: () => of("socket data"),
    };

    interceptor.intercept(nonHttpContext, next).subscribe({
      next: (val) => {
        expect(val).toBe("socket data");
        expect(mockLogger.info).not.toHaveBeenCalled();
        expect(mockLogger.warn).not.toHaveBeenCalled();
        expect(mockLogger.error).not.toHaveBeenCalled();
        done();
      },
    });
  });
});
