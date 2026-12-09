import { getServerConfig, HttpApiError } from '../../server/config';
import { requireAuthenticatedUser } from '../../server/authorization';
import {
  getHeader,
  handleApiError,
  handlePreflight,
  sendJson,
  type ApiRequest,
  type ApiResponse,
} from '../../server/http';
import {
  dispatchPendingPushOutbox,
  generateDailyTaskReminders,
} from '../../server/push';

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (handlePreflight(req, res)) return;

  try {
    // Scheduled Cron endpoint (Vercel Cron Jobs or Cloudflare Workers Cron Triggers)
    if (req.method === 'GET') {
      const cfg = getServerConfig();
      if (!cfg.cronSecret) {
        throw new HttpApiError(503, 'CONFIGURATION_REQUIRED', 'ยังไม่ได้ตั้งค่า CRON_SECRET สำหรับ Scheduled Job');
      }
      const authHeader = getHeader(req, 'authorization');
      if (authHeader !== `Bearer ${cfg.cronSecret}`) {
        throw new HttpApiError(401, 'UNAUTHORIZED_CRON', 'CRON_SECRET ไม่ถูกต้อง');
      }

      const reminders = await generateDailyTaskReminders();
      const push = await dispatchPendingPushOutbox(100);
      sendJson(res, 200, {
        ok: true,
        data: {
          reminders,
          push,
          ranAt: new Date().toISOString(),
        },
      });
      return;
    }

    // Authenticated on-demand outbox flush after user actions
    if (req.method === 'POST') {
      await requireAuthenticatedUser(req);
      const push = await dispatchPendingPushOutbox(30);
      sendJson(res, 200, { ok: true, data: push });
      return;
    }

    sendJson(res, 405, { ok: false, error: { code: 'METHOD_NOT_ALLOWED', message: 'Method not allowed' } });
  } catch (err) {
    handleApiError(res, err);
  }
}
