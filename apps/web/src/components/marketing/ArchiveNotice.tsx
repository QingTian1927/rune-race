import type { LegalLang } from '../../lib/legalDocuments'

/**
 * Shown above the legal documents in the solo-only build. The documents describe a full server, which
 * is not what this static site is.
 */
export function ArchiveNotice({ lang }: { lang: LegalLang }) {
  return (
    <div className="legal-doc surface" style={{ marginBottom: 18 }}>
      {lang === 'en' ? (
        <>
          <p>
            <strong>This is an archived copy of the project.</strong> It only has play against the computer: no
            accounts, no online rooms and no game server.
          </p>
          <p>
            Your display name, a random player ID and your settings are stored in your browser only. The in-game chat
            is simulated and your messages are not sent anywhere. The site is hosted on Render, which may log technical
            data such as IP addresses.
          </p>
          <p>The text below applies to full Rune Race servers that people run themselves.</p>
        </>
      ) : (
        <>
          <p>
            <strong>Đây là bản lưu trữ của dự án.</strong> Trang này chỉ còn chế độ chơi với máy: không có tài khoản,
            phòng online hay máy chủ game.
          </p>
          <p>
            Tên hiển thị, một mã người chơi ngẫu nhiên và các cài đặt chỉ được lưu trong trình duyệt của bạn. Khung
            chat là giả lập, tin nhắn không được gửi đi đâu. Trang được host trên Render, nên Render có thể ghi lại dữ
            liệu kỹ thuật như địa chỉ IP.
          </p>
          <p>Văn bản bên dưới áp dụng cho máy chủ Rune Race đầy đủ mà người dùng tự chạy.</p>
        </>
      )}
    </div>
  )
}
