ALTER TABLE invoice_requests MODIFY COLUMN source ENUM('manual', 'platform') NOT NULL DEFAULT 'manual';
