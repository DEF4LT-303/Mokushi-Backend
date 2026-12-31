import {
  ExecutionContext,
  ServiceUnavailableException,
  UnauthorizedException,
} from "@nestjs/common";
import { JpApiKeyGuard } from "./jp-api-key.guard";

describe("JpApiKeyGuard", () => {
  let guard: JpApiKeyGuard;
  const originalKey = process.env.JP_API_KEY;

  const createContext = (headers: Record<string, any> = {}): ExecutionContext =>
    ({
      switchToHttp: () => ({
        getRequest: () => ({ headers }),
      }),
    }) as unknown as ExecutionContext;

  beforeEach(() => {
    guard = new JpApiKeyGuard();
  });

  afterEach(() => {
    if (originalKey === undefined) {
      delete process.env.JP_API_KEY;
    } else {
      process.env.JP_API_KEY = originalKey;
    }
  });

  it("throws 503 ServiceUnavailableException when JP_API_KEY is not configured", () => {
    delete process.env.JP_API_KEY;
    expect(() =>
      guard.canActivate(createContext({ "x-api-key": "anything" })),
    ).toThrow(ServiceUnavailableException);
  });

  it("throws 401 UnauthorizedException when x-api-key header is missing or empty", () => {
    process.env.JP_API_KEY = "super-secret-key";

    expect(() => guard.canActivate(createContext({}))).toThrow(
      UnauthorizedException,
    );
    expect(() =>
      guard.canActivate(createContext({ "x-api-key": "" })),
    ).toThrow(UnauthorizedException);
    expect(() =>
      guard.canActivate(createContext({ "x-api-key": ["super-secret-key"] })),
    ).toThrow(UnauthorizedException);
  });

  it("throws 401 UnauthorizedException when key has wrong length or wrong value", () => {
    process.env.JP_API_KEY = "super-secret-key";

    expect(() =>
      guard.canActivate(createContext({ "x-api-key": "short" })),
    ).toThrow(UnauthorizedException);
    expect(() =>
      guard.canActivate(createContext({ "x-api-key": "super-secret-kez" })),
    ).toThrow(UnauthorizedException);
  });

  it("returns true when x-api-key matches JP_API_KEY", () => {
    process.env.JP_API_KEY = "super-secret-key";

    expect(
      guard.canActivate(createContext({ "x-api-key": "super-secret-key" })),
    ).toBe(true);
  });
});
