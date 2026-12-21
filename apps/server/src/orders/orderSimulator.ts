import type { OrderStatus } from '@twiggy/contracts';
import { getConfig } from '@twiggy/config';
import { getPrisma } from '@twiggy/database';
import { logStructured } from '@twiggy/shared';
import { sseBus } from '../realtime/sseBus.js';

const LIFECYCLE: OrderStatus[] = [
  'PLACED',
  'ACCEPTED',
  'PREPARING',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
];

let workerTimer: NodeJS.Timeout | null = null;
let isTicking = false;

export async function processDueOrderTransitions(): Promise<number> {
  if (isTicking) return 0;
  isTicking = true;
  let transitioned = 0;

  try {
    const prisma = await getPrisma();
    const now = new Date();
    const intervalMs = getConfig().ORDER_SIM_INTERVAL_MS;

    const dueOrders = await prisma.order.findMany({
      where: {
        status: { in: ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY'] },
        nextTransitionAt: { lte: now },
      },
      take: 25,
    });

    for (const order of dueOrders) {
      const idx = LIFECYCLE.indexOf(order.status as OrderStatus);
      if (idx === -1 || idx >= LIFECYCLE.length - 1) continue;

      const nextStatus = LIFECYCLE[idx + 1];
      const remainingSteps = LIFECYCLE.length - 1 - (idx + 1);
      const nextEta =
        nextStatus === 'DELIVERED'
          ? 0
          : Math.max(2, Math.round((order.etaMinutes * remainingSteps) / (remainingSteps + 1)));
      const nextTransitionAt =
        nextStatus === 'DELIVERED' ? null : new Date(Date.now() + intervalMs);

      const updated = await prisma.$transaction(async (tx) => {
        const res = await tx.order.update({
          where: { id: order.id },
          data: {
            status: nextStatus,
            etaMinutes: nextEta,
            nextTransitionAt,
          },
          include: {
            items: true,
            statusEvents: { orderBy: { createdAt: 'asc' } },
          },
        });
        await tx.orderStatusEvent.create({
          data: {
            orderId: order.id,
            status: nextStatus,
            note: `Simulated transition to ${nextStatus}`,
          },
        });
        return res;
      });

      sseBus.emitOrderUpdate(order.userId, {
        orderId: updated.id,
        orderNumber: updated.orderNumber,
        restaurantName: updated.restaurantName,
        status: updated.status,
        etaMinutes: updated.etaMinutes,
        isSimulated: updated.isSimulated,
        updatedAt: updated.updatedAt.toISOString(),
      });
      transitioned++;
    }
  } catch (err) {
    logStructured('error', 'order_simulator_tick_error', {
      error: err instanceof Error ? err.message : String(err),
    });
  } finally {
    isTicking = false;
  }

  return transitioned;
}

export function startOrderSimulatorWorker() {
  if (workerTimer) return;
  const pollMs = Math.min(2000, Math.max(250, Math.floor(getConfig().ORDER_SIM_INTERVAL_MS / 2)));
  workerTimer = setInterval(() => {
    void processDueOrderTransitions();
  }, pollMs);
  workerTimer.unref();
}

export function stopOrderSimulatorWorker() {
  if (workerTimer) {
    clearInterval(workerTimer);
    workerTimer = null;
  }
}
