export class AppError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
  }

  /** Подробности только для журнала сервера (клиенту не отдаются): например, ответ внешнего сервиса. */
  internalDetail?: string;

  withInternalDetail(detail: string): this {
    this.internalDetail = detail.slice(0, 1200);
    return this;
  }
}

export const notFound = (entity = "resource") => new AppError(404, "not_found", `${entity} not found`);
export const forbidden = (msg = "Forbidden") => new AppError(403, "forbidden", msg);
export const badRequest = (code: string, msg: string, details?: unknown) => new AppError(400, code, msg, details);
export const conflict = (code: string, msg: string) => new AppError(409, code, msg);
