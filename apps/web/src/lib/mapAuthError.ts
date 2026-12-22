import { AuthApiError } from './authClient'

type AuthErrorContext = 'signup' | 'login' | 'password'

/** Username rules enforced by the server (apps/server/src/http/auth.ts). */
export const USERNAME_HINT = '3-20 ký tự: chữ, số, "_", "." hoặc "-"'
export const PASSWORD_MIN_LENGTH = 8

export function mapAuthError(error: unknown, context: AuthErrorContext): string {
  if (error instanceof AuthApiError) {
    switch (error.code) {
      case 'BAD_RESPONSE':
      case 'NETWORK':
        return 'Không kết nối được máy chủ — hãy kiểm tra mạng rồi thử lại.'
      case 'RATE_LIMITED':
        return 'Bạn thao tác hơi nhanh — vui lòng đợi khoảng 1 phút rồi thử lại.'
      case 'USERNAME_TAKEN':
        return 'Tên đăng nhập này đã có người dùng — hãy chọn tên khác.'
      case 'INVALID_USERNAME':
        return `Tên đăng nhập không hợp lệ (${USERNAME_HINT}).`
      case 'INVALID_PASSWORD':
        return `Mật khẩu cần từ ${PASSWORD_MIN_LENGTH} đến 128 ký tự.`
      case 'INVALID_CREDENTIALS':
        return context === 'password'
          ? 'Mật khẩu hiện tại không đúng.'
          : 'Tên đăng nhập hoặc mật khẩu không đúng.'
      case 'ALREADY_SIGNED_IN':
        return 'Bạn đang đăng nhập bằng một tài khoản — hãy đăng xuất trước khi đăng ký tài khoản mới.'
      default:
        break
    }
  }

  if (error instanceof Error && error.message.trim()) return error.message
  if (context === 'signup') return 'Đăng ký thất bại — hãy thử lại.'
  if (context === 'password') return 'Đổi mật khẩu thất bại — hãy thử lại.'
  return 'Đăng nhập thất bại — hãy thử lại.'
}
