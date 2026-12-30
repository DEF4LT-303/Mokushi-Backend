import { ArgumentsHost, HttpException, HttpStatus } from "@nestjs/common";
import { AllExceptionsFilter } from "./all-exceptions.filter";
import { AppLoggerService } from "../logger/app-logger.service";

describe("AllExceptionsFilter", () => {
  let filter: AllExceptionsFilter;
  let mockLogger: jest.Mocked<AppLoggerService>;
  let mockResponse: any;
  let mockRequest: any;
  let mockHost: ArgumentsHost;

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

    filter = new AllExceptionsFilter(mockLogger);

    mockResponse = {
      headersSent: false,
      status: jest.fn().mockReturnThis(),
      json: jest.fn().mockReturnThis(),
    };

    mockRequest = {
      method: "GET",
      url: "/api/test",
      headers: {},
      ip: "127.0.0.1",
      requestId: "req-filter-123",
    };

    mockHost = {
      getType: () => "http",
      switchToHttp: () => ({
        getResponse: () => mockResponse,
        getRequest: () => mockRequest,
      }),
    } as unknown as ArgumentsHost;
  });

  it("should be defined", () => {
    expect(filter).toBeDefined();
  });

  it("should catch HttpException (404), log as WARN, and format client response", () => {
    const exception = new HttpException("Module not found", HttpStatus.NOT_FOUND);

    filter.catch(exception, mockHost);

    expect(mockLogger.warn).toHaveBeenCalledWith(
      expect.stringContaining("[GET] /api/test -> 404: Module not found"),
    );
    expect(mockLogger.error).not.toHaveBeenCalled();

    expect(mockResponse.status).toHaveBeenCalledWith(404);
    expect(mockResponse.json).toHaveBeenCalledWith(
      expect.objectContaining({
        statusCode: 404,
        message: "Module not found",
        requestId: "req-filter-123",
        path: "/api/test",
      }),
    );
  });

  it("should catch unhandled Error, log as ERROR with stack trace, and respond with 500", () => {
    const exception = new Error("Unexpected database crash");

    filter.catch(exception, mockHost);

    expect(mockLogger.error).toHaveBeenCalledWith(
      expect.stringContaining(
        "[GET] /api/test -> 500: Unexpected database crash",
      ),
      expect.stringContaining("Error: Unexpected database crash"),
    );
    expect(mockLogger.warn).not.toHaveBeenCalled();

    expect(mockResponse.status).toHaveBeenCalledWith(500);
    expect(mockResponse.json).toHaveBeenCalledWith(
      expect.objectContaining({
        statusCode: 500,
        message: "Unexpected database crash",
        requestId: "req-filter-123",
        path: "/api/test",
      }),
    );
  });

  it("should preserve validation error arrays from BadRequestException", () => {
    const validationErrors = ["email must be an email", "password is too weak"];
    const exception = new HttpException(
      { message: validationErrors, error: "Bad Request", statusCode: 400 },
      HttpStatus.BAD_REQUEST,
    );

    filter.catch(exception, mockHost);

    expect(mockResponse.status).toHaveBeenCalledWith(400);
    expect(mockResponse.json).toHaveBeenCalledWith(
      expect.objectContaining({
        message: validationErrors,
        error: "Bad Request",
        statusCode: 400,
        requestId: "req-filter-123",
      }),
    );
  });

  it("should return early if headers have already been sent", () => {
    mockResponse.headersSent = true;
    const exception = new Error("Post-send failure");

    filter.catch(exception, mockHost);

    expect(mockResponse.status).not.toHaveBeenCalled();
    expect(mockResponse.json).not.toHaveBeenCalled();
  });

  it("should ignore non-HTTP hosts", () => {
    const wsHost = {
      getType: () => "ws",
    } as unknown as ArgumentsHost;

    filter.catch(new Error("WS Error"), wsHost);

    expect(mockResponse.status).not.toHaveBeenCalled();
  });
});
