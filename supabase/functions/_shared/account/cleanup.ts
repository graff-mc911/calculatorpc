// Account deletion: rows in tables that may have been created outside migrations
// (no guaranteed ON DELETE CASCADE from auth.users). No Deno APIs: tested in scripts/verify-auth.mts.

export type DbError = { code?: string; message?: string } | null;

export interface CleanupDb {
  /** SELECT id FROM table WHERE column = value */
  selectIds(table: string, column: string, value: string): Promise<{ ids: string[]; error: DbError }>;
  /** DELETE FROM table WHERE column IN (values) */
  deleteIn(table: string, column: string, values: string[]): Promise<{ error: DbError }>;
}

// 42P01 / PGRST205 = table does not exist in this environment.
const isMissingTable = (e: DbError) => !!e && (e.code === "42P01" || e.code === "PGRST205");
const CHUNK = 200;

/**
 * expense_document_items has no user_id: ownership goes through expense_document_id,
 * so items are deleted via the caller's documents, then documents, then company_profile.
 */
export async function cleanupUserTables(db: CleanupDb, userId: string): Promise<{ ok: true } | { ok: false; table: string; code?: string }> {
  const docs = await db.selectIds("expense_documents", "user_id", userId);
  if (docs.error && !isMissingTable(docs.error)) return { ok: false, table: "expense_documents", code: docs.error.code };
  if (!docs.error) {
    for (let i = 0; i < docs.ids.length; i += CHUNK) {
      const { error } = await db.deleteIn("expense_document_items", "expense_document_id", docs.ids.slice(i, i + CHUNK));
      if (error && !isMissingTable(error)) return { ok: false, table: "expense_document_items", code: error.code };
    }
    const { error } = await db.deleteIn("expense_documents", "user_id", [userId]);
    if (error && !isMissingTable(error)) return { ok: false, table: "expense_documents", code: error.code };
  }
  const { error } = await db.deleteIn("company_profile", "user_id", [userId]);
  if (error && !isMissingTable(error)) return { ok: false, table: "company_profile", code: error.code };
  return { ok: true };
}
