// Unified error codes, actionable Chinese error messages, and API response envelopes.
import { z } from 'zod';

export const ERROR_CODES = [
  'INTERNAL_ERROR',
  'VALIDATION_ERROR',
  'NOT_FOUND',
  'CONFLICT',
  'RATE_LIMITED',
  'SERVICE_UNAVAILABLE',
  'UNAUTHORIZED',
  'TOKEN_EXPIRED',
  'INVALID_CREDENTIALS',
  'FORBIDDEN',
  'CSRF_ORIGIN_FORBIDDEN',
  'ADMIN_ONLY',
  'ACCOUNT_SUSPENDED',
  'ACCOUNT_EXPIRED',
  'PASSWORD_MISMATCH',
  'USER_NOT_FOUND',
  'USERNAME_TAKEN',
  'QUOTA_INSUFFICIENT',
  'ORAL_QUOTA_INSUFFICIENT',
  'QUOTA_RESERVATION_CONFLICT',
  'CONCURRENCY_LIMIT_REACHED',
  'CHANNEL_NOT_FOUND',
  'CHANNEL_UNAVAILABLE',
  'NO_HEALTHY_CHANNEL',
  'UPSTREAM_PROVIDER_ERROR',
  'UPSTREAM_TIMEOUT',
  'CHANNEL_CONNECTIVITY_FAILED',
  'UPLOAD_FILE_TOO_LARGE',
  'UPLOAD_INVALID_FORMAT',
  'UPLOAD_MAGIC_MISMATCH',
  'ASSET_NOT_FOUND',
  'VOICE_CLONE_FAILED',
  'VOICE_NOT_FOUND',
  'WORKFLOW_NOT_FOUND',
  'WORKFLOW_INVALID_STATE',
  'JOB_NOT_FOUND',
  'TEMPLATE_NOT_FOUND',
  'MENU_ITEM_NOT_FOUND',
  'COMPILATION_FAILED',
  'ORAL_PRESET_NOT_FOUND',
  'ORAL_PROJECT_NOT_FOUND',
  'ORAL_CHANNEL_REQUIRED',
  'VIDEO_ANALYZE_FAILED',
  'PURGE_CONFIRMATION_INVALID',
  'PURGE_IN_PROGRESS',
  'SYSTEM_ALREADY_INITIALIZED',
  'SYSTEM_NOT_INITIALIZED',
] as const;

export const ErrorCodeSchema = z.enum(ERROR_CODES);
export type ErrorCode = z.infer<typeof ErrorCodeSchema>;

export const ERROR_MESSAGES_ZH: Record<ErrorCode, string> = {
  INTERNAL_ERROR: '系统开小差了，请稍后重试或联系管理员。',
  VALIDATION_ERROR: '提交的内容格式有误，请检查必填项后重试。',
  NOT_FOUND: '请求的资源不存在或已被清理。',
  CONFLICT: '操作存在冲突，请刷新页面后重试。',
  RATE_LIMITED: '操作过于频繁，请稍候片刻再试。',
  SERVICE_UNAVAILABLE: '服务正在维护或繁忙，请稍后再试。',
  UNAUTHORIZED: '当前尚未登录，请先登录后继续操作。',
  TOKEN_EXPIRED: '登录状态已过期，请重新登录。',
  INVALID_CREDENTIALS: '账号或密码不正确，请核对后重试。',
  FORBIDDEN: '当前账号没有执行该操作的权限。',
  CSRF_ORIGIN_FORBIDDEN: '请求来源未通过同源安全校验，请刷新页面后重试。',
  ADMIN_ONLY: '该操作仅限管理员执行，请使用管理员账号登录。',
  ACCOUNT_SUSPENDED: '该账号已被停用，请联系管理员处理。',
  ACCOUNT_EXPIRED: '当前账号有效期已届满，请联系管理员延长有效期。',
  PASSWORD_MISMATCH: '当前密码验证失败，请重新输入。',
  USER_NOT_FOUND: '未找到对应的用户账号。',
  USERNAME_TAKEN: '该登录账号已存在，请更换其他用户名。',
  QUOTA_INSUFFICIENT: '可用视频次数不足，请联系管理员增加生成次数',
  ORAL_QUOTA_INSUFFICIENT: '口播剪辑可用次数不足，请联系管理员在后台为您补充口播次数。',
  QUOTA_RESERVATION_CONFLICT: '重复的任务提交请求已被拦截，请勿重复点击。',
  CONCURRENCY_LIMIT_REACHED: '同时生成的任务数已达上限，请等待现有任务完成后再提交。',
  CHANNEL_NOT_FOUND: '未找到指定的模型渠道配置。',
  CHANNEL_UNAVAILABLE: '对应能力的全局模型渠道暂未配置或不可用，请联系管理员在后台检查。',
  NO_HEALTHY_CHANNEL: '当前暂无健康的模型渠道可用，请稍后重试或检查渠道连通性。',
  UPSTREAM_PROVIDER_ERROR: '模型服务响应异常，系统已自动退还预扣视频次数，请稍后重试。',
  UPSTREAM_TIMEOUT: '模型生成超时，系统已自动退还预扣视频次数，请稍后重试。',
  CHANNEL_CONNECTIVITY_FAILED: '渠道连通性测试失败，请检查接口地址、密钥与模型名称。',
  UPLOAD_FILE_TOO_LARGE: '上传文件超出大小限制，请压缩后重新上传。',
  UPLOAD_INVALID_FORMAT: '不支持当前文件格式，请上传规范的图片、视频或音频素材。',
  UPLOAD_MAGIC_MISMATCH: '文件内容校验未通过，请确认文件未损坏且扩展名正确。',
  ASSET_NOT_FOUND: '未找到对应的素材文件，请重新上传。',
  VOICE_CLONE_FAILED: '声音克隆失败，请上传 10~30 秒清晰人声（MP3/WAV）后重试。',
  VOICE_NOT_FOUND: '未找到指定的克隆音色，可能已被删除。',
  WORKFLOW_NOT_FOUND: '未找到对应的创作作品，可能已被删除或清空。',
  WORKFLOW_INVALID_STATE: '当前作品状态不支持此操作，请刷新最新进度。',
  JOB_NOT_FOUND: '未找到对应的子任务记录。',
  TEMPLATE_NOT_FOUND: '所选视频模板不存在或已下架，请重新选择模板。',
  MENU_ITEM_NOT_FOUND: '部分已选菜单项已失效，请刷新页面后重新选择。',
  COMPILATION_FAILED: '镜头方案编排失败，请检查模板与素材配置后重试。',
  ORAL_PRESET_NOT_FOUND: '未找到对应的口播剪辑预设，请刷新后重新选择。',
  ORAL_PROJECT_NOT_FOUND: '未找到对应的口播剪辑项目或无访问权限。',
  ORAL_CHANNEL_REQUIRED: '尚未配置「AI 剪辑/代码」专用模型渠道，请先前往管理后台接入支持代码/多模态的模型。',
  VIDEO_ANALYZE_FAILED: '口播视频解析失败，请确认上传的是标准 MP4/MOV/WebM 视频文件后重试。',
  PURGE_CONFIRMATION_INVALID: '二次验证密码或确认口令不正确，已取消数据销毁操作。',
  PURGE_IN_PROGRESS: '数据清理任务正在执行中，请勿重复触发。',
  SYSTEM_ALREADY_INITIALIZED: '系统已完成初始化，请直接登录后台管理。',
  SYSTEM_NOT_INITIALIZED: '系统尚未完成首次初始化，请先完成安装向导配置。',
};

export const PaginationMetaSchema = z.object({
  page: z.number().int().min(1),
  pageSize: z.number().int().min(1).max(200),
  total: z.number().int().min(0),
  totalPages: z.number().int().min(0),
});
export type PaginationMeta = z.infer<typeof PaginationMetaSchema>;

export const PaginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});
export type PaginationQuery = z.infer<typeof PaginationQuerySchema>;

export interface ResponseMeta {
  requestId?: string;
  pagination?: PaginationMeta;
}

export interface ApiErrorPayload {
  code: ErrorCode;
  message: string;
  details?: unknown;
}

export interface ApiSuccessResponse<T> {
  ok: true;
  data: T;
  meta?: ResponseMeta;
}

export interface ApiErrorResponse {
  ok: false;
  error: ApiErrorPayload;
  meta?: ResponseMeta;
}

export type ApiResponse<T> = ApiSuccessResponse<T> | ApiErrorResponse;

const ERROR_CODE_SET: ReadonlySet<string> = new Set(ERROR_CODES);

export function isErrorCode(value: unknown): value is ErrorCode {
  return typeof value === 'string' && ERROR_CODE_SET.has(value);
}

export function getErrorMessageZh(code: ErrorCode, fallback?: string): string {
  return ERROR_MESSAGES_ZH[code] || fallback || ERROR_MESSAGES_ZH.INTERNAL_ERROR;
}

export function createSuccessResponse<T>(
  data: T,
  meta?: ResponseMeta,
): ApiSuccessResponse<T> {
  return meta ? { ok: true, data, meta } : { ok: true, data };
}

export function createErrorResponse(
  code: ErrorCode,
  message?: string,
  details?: unknown,
  meta?: ResponseMeta,
): ApiErrorResponse {
  const error: ApiErrorPayload = {
    code,
    message: message ?? getErrorMessageZh(code),
    ...(details !== undefined ? { details } : {}),
  };
  return meta ? { ok: false, error, meta } : { ok: false, error };
}
