using LabGuard.Shared.Security;
using Microsoft.Data.Sqlite;

namespace LabGuard.Service.Services;

/// <summary>
/// Buffers unsent telemetry payloads in a local SQLite database if internet drops,
/// then replays them in chronological order once connectivity returns.
/// </summary>
public sealed class OfflineTelemetryQueue
{
    private readonly string _connectionString;
    private readonly object _dbLock = new();

    public OfflineTelemetryQueue()
    {
        string baseDir = RuntimePathResolver.ResolveDataDirectory(
            AppContext.BaseDirectory,
            @"C:\ProgramData\LabGuard");
        string dbPath = Path.Combine(baseDir, "offline_queue.db");
        _connectionString = $"Data Source={dbPath}";
        InitializeSchema();
    }

    private void InitializeSchema()
    {
        lock (_dbLock)
        {
            using var conn = new SqliteConnection(_connectionString);
            conn.Open();
            using var cmd = conn.CreateCommand();
            cmd.CommandText = """
                CREATE TABLE IF NOT EXISTS queued_telemetry (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    payload_json TEXT NOT NULL,
                    created_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS local_active_session (
                    id INTEGER PRIMARY KEY CHECK (id = 1),
                    session_id TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS cached_blocklist (
                    id INTEGER PRIMARY KEY CHECK (id = 1),
                    rules_hash TEXT NOT NULL,
                    rules_json TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS cached_schedules (
                    id INTEGER PRIMARY KEY CHECK (id = 1),
                    schedules_hash TEXT NOT NULL,
                    schedules_json TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS queued_logouts (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    session_id TEXT NOT NULL,
                    reason TEXT NOT NULL,
                    created_at TEXT NOT NULL
                );
                """;
            cmd.ExecuteNonQuery();
        }
    }

    public void SaveSchedulesCache(string schedulesHash, string schedulesJson)
    {
        lock (_dbLock)
        {
            using var conn = new SqliteConnection(_connectionString);
            conn.Open();
            using var cmd = conn.CreateCommand();
            cmd.CommandText = """
                INSERT INTO cached_schedules (id, schedules_hash, schedules_json, updated_at)
                VALUES (1, $h, $j, $u)
                ON CONFLICT(id) DO UPDATE SET schedules_hash = $h, schedules_json = $j, updated_at = $u;
                """;
            cmd.Parameters.AddWithValue("$h", schedulesHash);
            cmd.Parameters.AddWithValue("$j", schedulesJson);
            cmd.Parameters.AddWithValue("$u", DateTimeOffset.UtcNow.ToString("O"));
            cmd.ExecuteNonQuery();
        }
    }

    public (string SchedulesHash, string SchedulesJson)? GetSchedulesCache()
    {
        lock (_dbLock)
        {
            using var conn = new SqliteConnection(_connectionString);
            conn.Open();
            using var cmd = conn.CreateCommand();
            cmd.CommandText = "SELECT schedules_hash, schedules_json FROM cached_schedules WHERE id = 1;";
            using var reader = cmd.ExecuteReader();
            if (!reader.Read()) return null;
            return (reader.GetString(0), reader.GetString(1));
        }
    }

    public void EnqueueLogout(string sessionId, string reason)
    {
        lock (_dbLock)
        {
            using var conn = new SqliteConnection(_connectionString);
            conn.Open();
            using var cmd = conn.CreateCommand();
            cmd.CommandText = "INSERT INTO queued_logouts (session_id, reason, created_at) VALUES ($s, $r, $c);";
            cmd.Parameters.AddWithValue("$s", sessionId);
            cmd.Parameters.AddWithValue("$r", reason);
            cmd.Parameters.AddWithValue("$c", DateTimeOffset.UtcNow.ToString("O"));
            cmd.ExecuteNonQuery();
        }
    }

    public List<(long Id, string SessionId, string Reason)> PeekLogouts(int maxCount = 10)
    {
        lock (_dbLock)
        {
            using var conn = new SqliteConnection(_connectionString);
            conn.Open();
            using var cmd = conn.CreateCommand();
            cmd.CommandText = "SELECT id, session_id, reason FROM queued_logouts ORDER BY id ASC LIMIT $m;";
            cmd.Parameters.AddWithValue("$m", maxCount);
            using var reader = cmd.ExecuteReader();
            var list = new List<(long, string, string)>();
            while (reader.Read())
            {
                list.Add((reader.GetInt64(0), reader.GetString(1), reader.GetString(2)));
            }
            return list;
        }
    }

    public void RemoveLogout(long id)
    {
        lock (_dbLock)
        {
            using var conn = new SqliteConnection(_connectionString);
            conn.Open();
            using var cmd = conn.CreateCommand();
            cmd.CommandText = "DELETE FROM queued_logouts WHERE id = $id;";
            cmd.Parameters.AddWithValue("$id", id);
            cmd.ExecuteNonQuery();
        }
    }

    public void SaveBlocklistCache(string rulesHash, string rulesJson)
    {
        lock (_dbLock)
        {
            using var conn = new SqliteConnection(_connectionString);
            conn.Open();
            using var cmd = conn.CreateCommand();
            cmd.CommandText = """
                INSERT INTO cached_blocklist (id, rules_hash, rules_json, updated_at)
                VALUES (1, $h, $j, $u)
                ON CONFLICT(id) DO UPDATE SET rules_hash = $h, rules_json = $j, updated_at = $u;
                """;
            cmd.Parameters.AddWithValue("$h", rulesHash);
            cmd.Parameters.AddWithValue("$j", rulesJson);
            cmd.Parameters.AddWithValue("$u", DateTimeOffset.UtcNow.ToString("O"));
            cmd.ExecuteNonQuery();
        }
    }

    public (string RulesHash, string RulesJson)? GetBlocklistCache()
    {
        lock (_dbLock)
        {
            using var conn = new SqliteConnection(_connectionString);
            conn.Open();
            using var cmd = conn.CreateCommand();
            cmd.CommandText = "SELECT rules_hash, rules_json FROM cached_blocklist WHERE id = 1;";
            using var reader = cmd.ExecuteReader();
            if (!reader.Read()) return null;
            return (reader.GetString(0), reader.GetString(1));
        }
    }

    public void SetActiveSession(string sessionId)
    {
        lock (_dbLock)
        {
            using var conn = new SqliteConnection(_connectionString);
            conn.Open();
            using var cmd = conn.CreateCommand();
            cmd.CommandText = """
                INSERT INTO local_active_session (id, session_id, updated_at)
                VALUES (1, $s, $u)
                ON CONFLICT(id) DO UPDATE SET session_id = $s, updated_at = $u;
                """;
            cmd.Parameters.AddWithValue("$s", sessionId);
            cmd.Parameters.AddWithValue("$u", DateTimeOffset.UtcNow.ToString("O"));
            cmd.ExecuteNonQuery();
        }
    }

    public string? GetActiveSession()
    {
        lock (_dbLock)
        {
            using var conn = new SqliteConnection(_connectionString);
            conn.Open();
            using var cmd = conn.CreateCommand();
            cmd.CommandText = "SELECT session_id FROM local_active_session WHERE id = 1;";
            return cmd.ExecuteScalar() as string;
        }
    }

    public void ClearActiveSession()
    {
        lock (_dbLock)
        {
            using var conn = new SqliteConnection(_connectionString);
            conn.Open();
            using var cmd = conn.CreateCommand();
            cmd.CommandText = "DELETE FROM local_active_session;";
            cmd.ExecuteNonQuery();
        }
    }

    public void Enqueue(string payloadJson)
    {
        lock (_dbLock)
        {
            using var conn = new SqliteConnection(_connectionString);
            conn.Open();
            using var cmd = conn.CreateCommand();
            cmd.CommandText = "INSERT INTO queued_telemetry (payload_json, created_at) VALUES ($p, $c);";
            cmd.Parameters.AddWithValue("$p", payloadJson);
            cmd.Parameters.AddWithValue("$c", DateTimeOffset.UtcNow.ToString("O"));
            cmd.ExecuteNonQuery();

            // Cap offline queue at 500 batches to prevent unbounded disk growth during prolonged outages
            using var trimCmd = conn.CreateCommand();
            trimCmd.CommandText = """
                DELETE FROM queued_telemetry
                WHERE id NOT IN (SELECT id FROM queued_telemetry ORDER BY id DESC LIMIT 500);
                """;
            trimCmd.ExecuteNonQuery();
        }
    }

    public List<(long Id, string PayloadJson)> PeekBatch(int maxItems = 10)
    {
        lock (_dbLock)
        {
            var list = new List<(long, string)>();
            using var conn = new SqliteConnection(_connectionString);
            conn.Open();
            using var cmd = conn.CreateCommand();
            cmd.CommandText = "SELECT id, payload_json FROM queued_telemetry ORDER BY id ASC LIMIT $lim;";
            cmd.Parameters.AddWithValue("$lim", maxItems);
            using var reader = cmd.ExecuteReader();
            while (reader.Read())
            {
                list.Add((reader.GetInt64(0), reader.GetString(1)));
            }
            return list;
        }
    }

    public void Remove(long id)
    {
        lock (_dbLock)
        {
            using var conn = new SqliteConnection(_connectionString);
            conn.Open();
            using var cmd = conn.CreateCommand();
            cmd.CommandText = "DELETE FROM queued_telemetry WHERE id = $id;";
            cmd.Parameters.AddWithValue("$id", id);
            cmd.ExecuteNonQuery();
        }
    }
}
