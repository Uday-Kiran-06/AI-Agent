import { EventEmitter } from 'node:events';

class SseBus extends EventEmitter {
  emitOrderUpdate(userId: string, orderPayload: unknown) {
    this.emit(`order:${userId}`, orderPayload);
  }
}

export const sseBus = new SseBus();
