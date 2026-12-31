import { RequestIdMiddleware } from "./request-id.middleware";
import { RequestContext } from "./request-context";
import { Request, Response } from "express";

describe("RequestIdMiddleware", () => {
  let middleware: RequestIdMiddleware;
  let mockRequest: Partial<Request>;
  let mockResponse: Partial<Response>;
  let nextFunction: jest.Mock;

  beforeEach(() => {
    middleware = new RequestIdMiddleware();
    mockRequest = {
      headers: {},
    };
    mockResponse = {
      setHeader: jest.fn(),
    };
    nextFunction = jest.fn();
  });

  it("should be defined", () => {
    expect(middleware).toBeDefined();
  });

  it("should generate a new requestId if x-request-id header is not present", () => {
    middleware.use(
      mockRequest as Request,
      mockResponse as Response,
      nextFunction,
    );

    expect(mockResponse.setHeader).toHaveBeenCalledWith(
      "x-request-id",
      expect.stringMatching(/^req-[a-f0-9]{8}$/),
    );
    expect((mockRequest as any).requestId).toMatch(/^req-[a-f0-9]{8}$/);
    expect(nextFunction).toHaveBeenCalled();
  });

  it("should reuse incoming x-request-id header if provided", () => {
    mockRequest.headers = { "x-request-id": "client-trace-12345" };

    middleware.use(
      mockRequest as Request,
      mockResponse as Response,
      nextFunction,
    );

    expect(mockResponse.setHeader).toHaveBeenCalledWith(
      "x-request-id",
      "client-trace-12345",
    );
    expect((mockRequest as any).requestId).toBe("client-trace-12345");
    expect(nextFunction).toHaveBeenCalled();
  });

  it("should make requestId accessible via RequestContext.getRequestId() inside next()", (done) => {
    mockRequest.headers = { "x-request-id": "async-test-id" };

    middleware.use(
      mockRequest as Request,
      mockResponse as Response,
      () => {
        expect(RequestContext.getRequestId()).toBe("async-test-id");
        done();
      },
    );
  });
});
