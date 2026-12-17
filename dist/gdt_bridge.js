/**
 * GDT Invoice Downloader — Tauri Frontend Bridge
 *
 * Hỗ trợ tự động:
 *  - Tauri v2 (`window.__TAURI__.core.invoke` + `window.__TAURI__.event.listen`, với `withGlobalTauri: true`)
 *  - Tauri v1 (`window.__TAURI__.tauri.invoke` + `window.__TAURI__.event.listen`)
 *  - Hoặc truyền hàm `{ invoke, listen }` thủ công khi dùng bundler ESM (`@tauri-apps/api/core`, `@tauri-apps/api/event`)
 */

export const GDT_EVENTS = Object.freeze({
  SYNC_PROGRESS: "gdt://sync-progress",
  DOWNLOAD_PROGRESS: "gdt://download-progress",
  SESSION_EXPIRED: "gdt://session-expired",
  SERVER_BLOCKED: "gdt://server-blocked",
});

export const INVOICE_DIRECTIONS = Object.freeze({
  PURCHASE: "purchase",
  SOLD: "sold",
});

export const INVOICE_CATEGORIES = Object.freeze({
  STANDARD_CODED: "standard_coded",
  STANDARD_UNCODED: "standard_uncoded",
  POS_CASH_REGISTER: "pos_cash_register",
});

export const STORAGE_LAYOUTS = Object.freeze({
  ORIGINAL_DATE_SHARDING: "original_date_sharding",
  HIERARCHICAL_BY_MONTH_AND_DIRECTION: "hierarchical_by_month_and_direction",
});

export const XML_STATUS = Object.freeze({
  NOT_DOWNLOADED: 0,
  EXIST: 1,
  FILE_MISSING: 2,
  NO_RECORD: 3,
  DOWNLOAD_ERROR: 4,
});

function resolveTauriInvoke(customInvoke) {
  if (typeof customInvoke === "function") return customInvoke;
  if (typeof window !== "undefined" && window.__TAURI__) {
    if (window.__TAURI__.core && typeof window.__TAURI__.core.invoke === "function") {
      return window.__TAURI__.core.invoke;
    }
    if (typeof window.__TAURI__.invoke === "function") {
      return window.__TAURI__.invoke;
    }
    if (window.__TAURI__.tauri && typeof window.__TAURI__.tauri.invoke === "function") {
      return window.__TAURI__.tauri.invoke;
    }
  }
  throw new Error(
    "Không tìm thấy Tauri invoke API. Hãy bật `withGlobalTauri: true` trong tauri.conf.json hoặc truyền `{ invoke, listen }` vào GdtDownloaderBridge."
  );
}

function resolveTauriListen(customListen) {
  if (typeof customListen === "function") return customListen;
  if (
    typeof window !== "undefined" &&
    window.__TAURI__ &&
    window.__TAURI__.event &&
    typeof window.__TAURI__.event.listen === "function"
  ) {
    return window.__TAURI__.event.listen;
  }
  throw new Error(
    "Không tìm thấy Tauri event.listen API. Hãy bật `withGlobalTauri: true` hoặc truyền `{ listen }` vào GdtDownloaderBridge."
  );
}

export class GdtDownloaderBridge {
  /**
   * @param {{ invoke?: Function, listen?: Function }} [options]
   */
  constructor(options = {}) {
    this._customInvoke = options.invoke;
    this._customListen = options.listen;
  }

  _invoke(cmd, args = {}) {
    const fn = resolveTauriInvoke(this._customInvoke);
    return fn(cmd, args);
  }

  _listen(eventName, handler) {
    const fn = resolveTauriListen(this._customListen);
    return fn(eventName, (event) => handler(event.payload, event));
  }

  /**
   * Lấy Captcha mới từ Cổng Tổng cục Thuế (`GET /api/captcha`).
   * @param {boolean} [isSco=false] - `false` cho đăng nhập chuẩn, `true` cho tra cứu Máy tính tiền (SCO)
   * @returns {Promise<{ ckey: string, is_svg: boolean, raw_content: string, data_url: string, image_bytes: number[] }>}
   */
  async getCaptcha(isSco = false) {
    return this._invoke("gdt_get_captcha", { isSco });
  }

  /**
   * Gắn nhanh ảnh Captcha (SVG hoặc PNG Base64) lên một phần tử `<img>` trên DOM.
   * @param {HTMLImageElement} imgElement
   * @param {boolean} [isSco=false]
   * @returns {Promise<{ ckey: string, is_svg: boolean, data_url: string }>}
   */
  async loadCaptchaIntoImage(imgElement, isSco = false) {
    const captcha = await this.getCaptcha(isSco);
    if (imgElement) {
      imgElement.src = captcha.data_url;
      imgElement.alt = "Mã xác thực Captcha Tổng cục Thuế";
    }
    return captcha;
  }

  /**
   * Đăng nhập tài khoản doanh nghiệp vào Cổng Thuế (`POST /api/security-taxpayer/authenticate`).
   * @param {{ username: string, password: string, cvalue: string, ckey: string }} params
   * @returns {Promise<{ username: string, token: string, session_primed: boolean }>}
   */
  async login({ username, password, cvalue, ckey }) {
    return this._invoke("gdt_login", { username, password, cvalue, ckey });
  }

  /**
   * Nạp trực tiếp JWT Token đã lấy từ trình duyệt vào bộ nhớ phiên Rust.
   * @param {{ username: string, token: string }} params
   */
  async setManualToken({ username, token }) {
    return this._invoke("gdt_set_manual_token", { username, token });
  }

  /**
   * Kiểm tra phiên hiện tại còn hiệu lực trên Cổng Thuế hay không (`/check-session`).
   * @param {string} username - Mã số thuế
   */
  async checkSession(username) {
    return this._invoke("gdt_check_session", { username });
  }

  /**
   * Lấy hồ sơ người nộp thuế (`/profile`).
   * @param {string} username - Mã số thuế
   */
  async getProfile(username) {
    return this._invoke("gdt_get_profile", { username });
  }

  /**
   * Đăng xuất và xóa token khỏi bộ nhớ Rust.
   * @param {string} username
   */
  async logout(username) {
    return this._invoke("gdt_logout", { username });
  }

  /**
   * Ghi đè cấu hình Endpoint URL hoặc tham số Rate Limit tại runtime.
   * @param {{ endpoints?: Object, rateLimits?: Object }} config
   */
  async updateConfig({ endpoints = null, rateLimits = null } = {}) {
    return this._invoke("gdt_update_config", { endpoints, rateLimits });
  }

  /**
   * Quét toàn bộ hóa đơn theo bộ lọc: GTGT, Bán hàng, Máy tính tiền (Mua vào & Bán ra).
   * Tự động chia lát ngày (31 ngày theo tháng / 10 ngày SCO), Adaptive Splitting và phân trang `state`.
   */
  async queryInvoices(filter) {
    const payload = {
      username: filter.username,
      from_date: filter.from_date,
      to_date: filter.to_date,
      directions: filter.directions ?? [INVOICE_DIRECTIONS.PURCHASE, INVOICE_DIRECTIONS.SOLD],
      categories: filter.categories ?? [
        INVOICE_CATEGORIES.STANDARD_CODED,
        INVOICE_CATEGORIES.STANDARD_UNCODED,
        INVOICE_CATEGORIES.POS_CASH_REGISTER,
      ],
      khmshdon_filter: filter.khmshdon_filter ?? [],
      tthai_filter: filter.tthai_filter ?? [],
      sco_captcha_key: filter.sco_captcha_key ?? null,
      sco_captcha_value: filter.sco_captcha_value ?? null,
    };
    return this._invoke("gdt_query_invoices", { filter: payload });
  }

  /**
   * Lấy JSON chi tiết đầy đủ (gồm danh sách dòng hàng `hdhhdvu`) của 1 hóa đơn.
   */
  async getInvoiceDetail({ username, nbmst, khhdon, shdon, khmshdon, isSco = false }) {
    return this._invoke("gdt_get_invoice_detail", {
      username,
      nbmst: String(nbmst),
      khhdon: String(khhdon),
      shdon: String(shdon),
      khmshdon: Number(khmshdon),
      isSco,
    });
  }

  /**
   * Tải 1 hóa đơn gốc (ZIP -> giải nén XML/HTML/PDF).
   */
  async downloadInvoice(request) {
    return this._invoke("gdt_download_invoice", {
      request: {
        username: request.username,
        invoice: request.invoice,
        output_dir: request.output_dir ?? null,
        storage_layout: request.storage_layout ?? STORAGE_LAYOUTS.ORIGINAL_DATE_SHARDING,
        skip_existing: request.skip_existing ?? true,
      },
    });
  }

  /**
   * Tải hàng loạt hóa đơn gốc (mặc định tối đa 2 luồng đồng thời) và nhận tiến trình qua `onDownloadProgress`.
   */
  async downloadBatch(request) {
    return this._invoke("gdt_download_batch", {
      request: {
        username: request.username,
        invoices: request.invoices,
        output_dir: request.output_dir ?? null,
        storage_layout: request.storage_layout ?? STORAGE_LAYOUTS.ORIGINAL_DATE_SHARDING,
        skip_existing: request.skip_existing ?? true,
        max_concurrency: request.max_concurrency ?? 2,
      },
    });
  }

  /**
   * Đọc danh sách file XML vừa tải từ ổ đĩa thành mảng `XmlFileEntry` để nạp thẳng vào bảng kê hiện tại.
   * @param {string[]} paths
   */
  async readDownloadedXmls(paths) {
    return this._invoke("gdt_read_downloaded_xmls", { paths });
  }

  /**
   * Hủy tiến trình quét hoặc tải hàng loạt đang thực thi.
   */
  async cancelOperations() {
    return this._invoke("gdt_cancel_operations");
  }

  /**
   * Tính mã SHA-256 của danh sách hóa đơn để so sánh thay đổi dữ liệu.
   */
  async calculateChunkHash(invoices) {
    return this._invoke("gdt_calculate_chunk_hash", { invoices });
  }

  onSyncProgress(callback) {
    return this._listen(GDT_EVENTS.SYNC_PROGRESS, callback);
  }

  onDownloadProgress(callback) {
    return this._listen(GDT_EVENTS.DOWNLOAD_PROGRESS, callback);
  }

  onSessionExpired(callback) {
    return this._listen(GDT_EVENTS.SESSION_EXPIRED, callback);
  }

  onServerBlocked(callback) {
    return this._listen(GDT_EVENTS.SERVER_BLOCKED, callback);
  }
}

export const gdtBridge = new GdtDownloaderBridge();
export default gdtBridge;

// Gắn sẵn lên window để các handler inline (onclick) trong Vanilla JS gọi trực tiếp
if (typeof window !== "undefined") {
  window.gdtBridge = gdtBridge;
  window.GdtDownloaderBridge = GdtDownloaderBridge;
  window.GDT_EVENTS = GDT_EVENTS;
  window.INVOICE_DIRECTIONS = INVOICE_DIRECTIONS;
  window.INVOICE_CATEGORIES = INVOICE_CATEGORIES;
  window.STORAGE_LAYOUTS = STORAGE_LAYOUTS;
  window.XML_STATUS = XML_STATUS;
}
