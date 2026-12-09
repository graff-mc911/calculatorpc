import { supabase } from '../../lib/supabase';
import { retryDelayMs, shouldRetry } from './retry';
import type { AiMode, AiResult } from '../../../supabase/functions/_shared/ai/schema';

export type { AiMode, AiResult };

export type AiRequestBody = {
  mode?: AiMode;
  text?: string;
  /** data:image/...;base64 URLs, max 4, ≤4 MB each (resize before sending). */
  images?: string[];
  language?: string;
  units?: 'metric' | 'imperial';
};

const ERRORS: Record<string, string> = {
  no_subscription: 'Інтелектуальні функції доступні з підпискою MAISTRO PRO',
  rate_minute: 'Забагато запитів. Зачекайте хвилину',
  rate_day: 'Денний ліміт запитів вичерпано',
  budget: 'Місячний ліміт AI-запитів вичерпано',
  global_budget: 'AI тимчасово недоступний. Спробуйте пізніше',
  quota_ai: 'Місячний ліміт AI-запитів тарифу вичерпано',
  quota_receipts: 'Місячний ліміт сканувань чеків вичерпано',
  ai_timeout: 'Сервіс не відповів вчасно. Спробуйте ще раз',
  ai_unavailable: 'Сервіс тимчасово недоступний',
  invalid_ai_output: 'Не вдалося розібрати відповідь. Спробуйте уточнити запит',
  ai_not_configured: 'Інтелектуальний модуль ще не налаштовано',
  text_too_long: 'Опис занадто довгий (макс. 2000 символів)',
  too_many_images: 'Максимум 4 фото за раз',
  image_too_large: 'Фото завелике (макс. 4 МБ)',
  image_bad_format: 'Непідтримуваний формат фото',
  empty_request: 'Опишіть завдання або додайте фото',
  busy: 'Зараз багато запитів. Спробуйте за хвилину',
};

export class AiError extends Error {}

/** Calls the ai-router Edge Function. All AI traffic goes through here; no keys in the browser. */
export async function askAi(body: AiRequestBody): Promise<AiResult> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await askAiOnce(body);
    } catch (e) {
      if (!(e instanceof AiCodeError) || !shouldRetry(e.code, attempt)) throw e;
      await new Promise((r) => setTimeout(r, retryDelayMs(attempt)));
    }
  }
}

class AiCodeError extends AiError {
  constructor(public code: string, message: string) {
    super(message);
  }
}

async function askAiOnce(body: AiRequestBody): Promise<AiResult> {
  const { data, error } = await supabase.functions.invoke('ai-router', { body });
  if (error) {
    let code = '';
    const ctx = (error as { context?: Response }).context;
    if (ctx && typeof ctx.json === 'function') {
      try {
        code = ((await ctx.json()) as { error?: string }).error || '';
      } catch {
        /* not json */
      }
    }
    if (!ctx || ctx.status === 404) code = code || 'ai_not_configured';
    throw new AiCodeError(code, ERRORS[code] || 'Помилка. Спробуйте ще раз');
  }
  return (data as { result: AiResult }).result;
}

/** Downscale a photo in the browser before upload (keeps requests small and cheap). */
/** Photos sent to AI are downscaled to this side (fewer image tokens); originals are stored untouched. */
export const AI_IMAGE_MAX_SIDE = 1024;

export async function fileToDataUrl(file: File, maxSide = 1600, quality = 0.82): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas.toDataURL('image/jpeg', quality);
}
