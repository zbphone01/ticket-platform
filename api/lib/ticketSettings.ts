import type { RowDataPacket } from "mysql2/promise";
import { createMysqlConnection } from "../queries/connection";

type Connection = Awaited<ReturnType<typeof createMysqlConnection>>;

export type TicketInformationSettings = {
  autoFillProjectInfo: boolean;
  autoFillDonationDate: boolean;
  ticketCode: string;
  reviewerMode: "review_account" | "custom";
  customReviewer: string;
  payee: string;
};

type TicketInformationSettingsRow = RowDataPacket & {
  autoFillProjectInfo: number;
  autoFillDonationDate: number;
  ticketCode: string;
  reviewerMode: "review_account" | "custom";
  customReviewer: string;
  payee: string;
};

export const DEFAULT_TICKET_INFORMATION_SETTINGS: TicketInformationSettings = {
  autoFillProjectInfo: true,
  autoFillDonationDate: true,
  ticketCode: "",
  reviewerMode: "review_account",
  customReviewer: "",
  payee: "",
};

function publicSettings(row: TicketInformationSettingsRow): TicketInformationSettings {
  return {
    autoFillProjectInfo: Boolean(row.autoFillProjectInfo),
    autoFillDonationDate: Boolean(row.autoFillDonationDate),
    ticketCode: row.ticketCode,
    reviewerMode: row.reviewerMode,
    customReviewer: row.customReviewer,
    payee: row.payee,
  };
}

async function selectTicketInformationSettings(
  connection: Connection,
  lockForSnapshot = false,
) {
  const [rows] = await connection.query<TicketInformationSettingsRow[]>(
    `SELECT
       auto_fill_project_info AS autoFillProjectInfo,
       auto_fill_donation_date AS autoFillDonationDate,
       ticket_code AS ticketCode,
       reviewer_mode AS reviewerMode,
       custom_reviewer AS customReviewer,
       payee
     FROM ticket_platform_settings
     WHERE id = 1
     LIMIT 1${lockForSnapshot ? " FOR SHARE" : ""}`,
  );
  return rows[0] ? publicSettings(rows[0]) : null;
}

export async function getTicketInformationSettings() {
  const connection = await createMysqlConnection();
  try {
    return await selectTicketInformationSettings(connection)
      ?? DEFAULT_TICKET_INFORMATION_SETTINGS;
  } finally {
    await connection.end();
  }
}

export async function updateTicketInformationSettings(
  settings: TicketInformationSettings,
  updatedBy: number,
) {
  const connection = await createMysqlConnection();
  try {
    await connection.beginTransaction();
    await connection.execute(
      `INSERT INTO ticket_platform_settings (
         id, auto_fill_project_info, auto_fill_donation_date,
         ticket_code, reviewer_mode, custom_reviewer, payee, updated_by
       ) VALUES (1, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         auto_fill_project_info = VALUES(auto_fill_project_info),
         auto_fill_donation_date = VALUES(auto_fill_donation_date),
         ticket_code = VALUES(ticket_code),
         reviewer_mode = VALUES(reviewer_mode),
         custom_reviewer = VALUES(custom_reviewer),
         payee = VALUES(payee),
         updated_by = VALUES(updated_by),
         updated_at = CURRENT_TIMESTAMP`,
      [
        settings.autoFillProjectInfo,
        settings.autoFillDonationDate,
        settings.ticketCode,
        settings.reviewerMode,
        settings.customReviewer,
        settings.payee,
        updatedBy,
      ],
    );
    const updated = await selectTicketInformationSettings(connection)
      ?? DEFAULT_TICKET_INFORMATION_SETTINGS;
    await connection.commit();
    return updated;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    await connection.end();
  }
}

export async function loadTicketInformationSettingsSnapshot(
  connection: Connection,
): Promise<TicketInformationSettings> {
  await connection.execute(
    `INSERT IGNORE INTO ticket_platform_settings (
       id, auto_fill_project_info, auto_fill_donation_date
     ) VALUES (1, 1, 1)`,
  );
  return await selectTicketInformationSettings(connection, true)
    ?? DEFAULT_TICKET_INFORMATION_SETTINGS;
}
