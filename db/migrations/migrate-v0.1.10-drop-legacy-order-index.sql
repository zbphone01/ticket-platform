-- v0.1.10: 新窄表投影完成后删除旧三行单号索引方案。
-- 必须先部署不再引用旧表的认账 v10.68 和票据 v0.1.10，再执行本迁移。
-- DROP TABLE 会同时删除表内全部数据、索引和外键；脚本可重复执行。

DROP TABLE IF EXISTS `invoice_order_identifiers`;
DROP TABLE IF EXISTS `invoice_order_index_jobs`;
