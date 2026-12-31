import { AsyncLocalStorage } from "node:async_hooks";
import { RequestStore } from "./logger.types";

export class RequestContext {
  private static readonly storage = new AsyncLocalStorage<RequestStore>();

  static run<T>(store: RequestStore, callback: () => T): T {
    return this.storage.run(store, callback);
  }

  static getStore(): RequestStore | undefined {
    return this.storage.getStore();
  }

  static getRequestId(): string | undefined {
    return this.storage.getStore()?.requestId;
  }

  static getUserId(): string | undefined {
    return this.storage.getStore()?.userId;
  }

  static setUserId(userId: string): void {
    const store = this.storage.getStore();
    if (store) {
      store.userId = userId;
    }
  }
}
