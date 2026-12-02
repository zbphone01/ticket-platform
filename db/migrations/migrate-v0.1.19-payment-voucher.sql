-- v0.1.19: 人工开票支付凭证元数据。
-- 图片原图不进入数据库；服务端压缩后的 WebP 文件保存在持久化目录中。
-- 同一开票申请最多保存一张凭证，保存后不可替换。

CREATE TABLE IF NOT EXISTS `invoice_payment_vouchers` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `request_id` bigint unsigned NOT NULL,
  `content_sha256` char(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `storage_key` varchar(200) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `mime_type` varchar(50) NOT NULL DEFAULT 'image/webp',
  `size_bytes` int unsigned NOT NULL,
  `pixel_width` int unsigned NOT NULL,
  `pixel_height` int unsigned NOT NULL,
  `uploader_id` bigint unsigned NOT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `ipv_request_uq` (`request_id`),
  CONSTRAINT `ipv_request_fk`
    FOREIGN KEY (`request_id`) REFERENCES `invoice_requests` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
