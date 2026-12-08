// The admin panel's connection to the API. Every call goes to /api/v1/admin on our own address;
// the session lives in an HttpOnly cookie, so there is no token to keep here.
import type { Media } from './types';

const BASE = '/api/v1/admin';

export class ApiFail extends Error {
  constructor(
    public status: number,
    public code: string,
    public reason = '',
    public fields: Record<string, string> = {},
    public rule = '',
  ) {
    super(code);
  }
}

/** Fired when the session is gone: the shell shows the sign-in screen. */
export const SIGNED_OUT = 'gtc:signed-out';

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(BASE + path, {
      method,
      credentials: 'same-origin',
      cache: 'no-store',
      headers: body instanceof FormData || body === undefined ? undefined : { 'content-type': 'application/json' },
      body: body instanceof FormData ? body : body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiFail(0, 'network');
  }
  if (res.ok) return (res.headers.get('content-type') ?? '').includes('json') ? ((await res.json()) as T) : ((await res.text()) as T);
  let data: { error?: string; reason?: string; fields?: Record<string, string>; rule?: string } = {};
  try { data = await res.json(); } catch { /* not JSON: a proxy error page */ }
  if (res.status === 401 && path !== '/login') window.dispatchEvent(new Event(SIGNED_OUT));
  throw new ApiFail(res.status, data.error ?? 'error', data.reason, data.fields, data.rule);
}

export const get = <T>(path: string) => request<T>('GET', path);
export const post = <T>(path: string, body: unknown = {}) => request<T>('POST', path, body);
export const put = <T>(path: string, body: unknown) => request<T>('PUT', path, body);
export const patch = <T>(path: string, body: unknown) => request<T>('PATCH', path, body);
export const del = <T = { ok: true }>(path: string) => request<T>('DELETE', path);

/** Uploads photos; the server scales them down and returns the library entries. */
export function upload(files: File[]): Promise<Media[]> {
  const form = new FormData();
  for (const f of files) form.append('file', f, f.name);
  return request<Media[]>('POST', '/media/upload', form);
}

const FIELD: Record<string, string> = {
  required: 'Заполните это поле.',
  invalid: 'Проверьте значение.',
  reserved: 'Этот адрес занят разделом сайта — выберите другой.',
  short: 'Слишком коротко.',
};
/** What to tell the person when a field is refused. */
export const fieldText = (code: string | undefined): string => (code ? (FIELD[code] ?? 'Проверьте значение.') : '');

/** A human sentence for any failure, in Russian. */
export function errorText(e: unknown): string {
  if (!(e instanceof ApiFail)) return 'Что-то пошло не так. Попробуйте ещё раз.';
  if (e.code === 'network') return 'Нет связи с сервером. Проверьте интернет и попробуйте ещё раз.';
  if (e.status === 401) return 'Сессия закончилась — войдите снова.';
  if (e.status === 403) return 'У вашей роли нет доступа к этому действию.';
  if (e.status === 404) return 'Не найдено: возможно, это уже удалили.';
  if (e.status === 413) return 'Файл слишком большой.';
  if (e.status === 429) return 'Слишком много попыток. Подождите десять минут.';
  if (e.code === 'conflict') {
    if (e.reason === 'taken') return e.rule.includes('email') ? 'Аккаунт с такой почтой уже есть.' : 'Такой адрес или код уже занят — укажите другой.';
    if (e.reason === 'in_use') return 'Нельзя удалить: это используется на сайте. Сначала уберите его оттуда.';
    if (e.reason === 'last_owner') return 'Это единственный владелец — сначала назначьте другого.';
    if (e.reason === 'self') return 'Свой аккаунт удалить нельзя.';
    if (e.reason === 'no_bot') return 'Telegram-бот не подключён на сервере.';
  }
  if (e.code === 'validation') {
    const [field, code] = Object.entries(e.fields)[0] ?? [];
    return field ? `Поле «${field}»: ${fieldText(code).toLowerCase()}` : 'Проверьте заполнение полей.';
  }
  if (e.code === 'invalid') {
    if (e.reason === 'credentials') return 'Неверная почта или пароль.';
    if (e.reason === 'not_an_image') return 'Это не фото — выберите файл JPG, PNG или WebP.';
    if (e.reason === 'too_large') return 'Файл слишком большой.';
    if (e.reason === 'value') return 'Одно из значений не подходит — проверьте числа и даты.';
    return 'Данные не приняты — проверьте заполнение.';
  }
  return 'Сервер не смог выполнить запрос. Попробуйте ещё раз.';
}
