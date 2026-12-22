const MAX_BODY_BYTES = 1024 * 1024;
const MAX_COVER_DATA_LENGTH = 700000;
const MAX_CHAPTERS = 1000;

function responseHeaders() {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Cache-Control": "no-store",
    "Content-Type": "application/json; charset=utf-8"
  };
}

function jsonResponse(data, status) {
  return new Response(JSON.stringify(data), {
    status: status || 200,
    headers: responseHeaders()
  });
}

function errorResponse(message, status) {
  return jsonResponse({ error: message }, status);
}

function isValidDate(value) {
  if (value === null || value === "") return true;
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + "T00:00:00.000Z");
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function normalizeRecord(row) {
  return {
    memberName: row.member_name,
    bookTitle: row.book_title,
    author: row.author,
    startedOn: row.started_on,
    finishedOn: row.finished_on,
    currentPage: row.current_page,
    totalPages: row.total_pages,
    progressPercent: row.progress_percent,
    isPublic: row.is_public === 1,
    chapterProgress: JSON.parse(row.chapter_progress_json),
    updatedAt: row.updated_at
  };
}

async function readJson(request) {
  const contentLength = Number(request.headers.get("Content-Length") || 0);
  if (contentLength > MAX_BODY_BYTES) throw new Error("요청 크기가 너무 큽니다.");
  const text = await request.text();
  if (text.length > MAX_BODY_BYTES) throw new Error("요청 크기가 너무 큽니다.");
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error("JSON 형식의 요청 본문이 필요합니다.");
  }
}

function validName(value) {
  return typeof value === "string" && value.trim().length > 0 && value.trim().length <= 24;
}

function validPageCount(value) {
  return Number.isInteger(value) && value >= 0 && value <= 1000000000;
}

function validCoverData(value) {
  return typeof value === "string" &&
    value.length <= MAX_COVER_DATA_LENGTH &&
    /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(value);
}

function validateChapterProgress(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("목차별 진도 형식이 올바르지 않습니다.");
  }
  const entries = Object.entries(value);
  if (entries.length > MAX_CHAPTERS) throw new Error("목차 수가 너무 많습니다.");
  const result = {};
  for (const [index, item] of entries) {
    if (!/^\d{1,4}$/.test(index) || !item || typeof item !== "object" || Array.isArray(item)) {
      throw new Error("목차별 진도 형식이 올바르지 않습니다.");
    }
    if (typeof item.done !== "boolean" || (item.at !== null && item.at !== undefined && !isValidDate(item.at))) {
      throw new Error("목차별 읽기 날짜가 올바르지 않습니다.");
    }
    result[index] = { done: item.done, at: item.done ? (item.at || null) : null };
  }
  return result;
}

async function handleApi(request, env, url) {
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: responseHeaders() });
  }
  if (!env.DB) return errorResponse("D1 데이터베이스 바인딩(DB)이 설정되지 않았습니다.", 503);

  if (url.pathname === "/api/health" && request.method === "GET") {
    await env.DB.prepare("SELECT 1").first();
    return jsonResponse({ ok: true, service: "very-morning-data" });
  }

  if (url.pathname === "/api/members" && request.method === "GET") {
    const result = await env.DB.prepare("SELECT name FROM members ORDER BY name COLLATE NOCASE").all();
    return jsonResponse({ members: result.results.map(function (row) { return row.name; }) });
  }

  if (url.pathname === "/api/members" && request.method === "POST") {
    const body = await readJson(request);
    if (!validName(body.name)) return errorResponse("회원 이름은 1~24자로 입력해주세요.", 400);
    const name = body.name.trim();
    try {
      await env.DB.prepare("INSERT INTO members (name) VALUES (?)").bind(name).run();
    } catch (error) {
      const existing = await env.DB.prepare("SELECT name FROM members WHERE name = ?").bind(name).first();
      if (existing) return errorResponse("이미 등록된 회원 이름입니다.", 409);
      throw error;
    }
    return jsonResponse({ name: name }, 201);
  }

  if (url.pathname === "/api/members" && request.method === "DELETE") {
    const name = url.searchParams.get("name");
    if (!validName(name)) return errorResponse("삭제할 회원 이름이 올바르지 않습니다.", 400);
    await env.DB.prepare("DELETE FROM members WHERE name = ?").bind(name.trim()).run();
    return jsonResponse({ deleted: name.trim() });
  }

  if (url.pathname === "/api/reading-records" && request.method === "GET") {
    const member = url.searchParams.get("member");
    if (member !== null && !validName(member)) return errorResponse("회원 이름이 올바르지 않습니다.", 400);
    const result = await env.DB.prepare("SELECT * FROM reading_records ORDER BY updated_at DESC").all();
    return jsonResponse({ records: result.results.map(normalizeRecord) });
  }

  if (url.pathname === "/api/book-covers" && request.method === "GET") {
    const bookTitle = url.searchParams.get("bookTitle");
    if (bookTitle !== null && (!bookTitle.trim() || bookTitle.trim().length > 120)) {
      return errorResponse("책 제목이 올바르지 않습니다.", 400);
    }
    const result = bookTitle
      ? await env.DB.prepare("SELECT book_title, cover_data_url FROM book_covers WHERE book_title = ?").bind(bookTitle.trim()).all()
      : await env.DB.prepare("SELECT book_title, cover_data_url FROM book_covers ORDER BY book_title COLLATE NOCASE").all();
    return jsonResponse({
      covers: result.results.map(function (row) {
        return { bookTitle: row.book_title, coverData: row.cover_data_url };
      })
    });
  }

  if (url.pathname === "/api/book-covers" && request.method === "PUT") {
    const body = await readJson(request);
    if (!body || typeof body !== "object" || Array.isArray(body) ||
      typeof body.bookTitle !== "string" || !body.bookTitle.trim() || body.bookTitle.trim().length > 120) {
      return errorResponse("책 제목은 1~120자로 입력해주세요.", 400);
    }
    if (!validCoverData(body.coverData)) return errorResponse("표지 이미지는 JPEG, PNG 또는 WebP 형식의 700KB 이하 파일이어야 합니다.", 400);
    const bookTitle = body.bookTitle.trim();
    await env.DB.prepare(
      "INSERT INTO book_covers (book_title, cover_data_url) VALUES (?, ?) " +
      "ON CONFLICT(book_title) DO UPDATE SET cover_data_url = excluded.cover_data_url, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')"
    ).bind(bookTitle, body.coverData).run();
    return jsonResponse({ bookTitle: bookTitle });
  }

  if (url.pathname === "/api/reading-records" && request.method === "DELETE") {
    const bookTitle = url.searchParams.get("bookTitle");
    if (typeof bookTitle !== "string" || !bookTitle.trim() || bookTitle.trim().length > 120) {
      return errorResponse("삭제할 책 제목이 올바르지 않습니다.", 400);
    }
    await env.DB.prepare("DELETE FROM reading_records WHERE book_title = ?").bind(bookTitle.trim()).run();
    await env.DB.prepare("DELETE FROM book_covers WHERE book_title = ?").bind(bookTitle.trim()).run();
    return jsonResponse({ deletedBookTitle: bookTitle.trim() });
  }

  if (url.pathname === "/api/reading-records" && (request.method === "PUT" || request.method === "POST")) {
    const body = await readJson(request);
    if (!validName(body.memberName)) return errorResponse("회원 이름은 1~24자로 입력해주세요.", 400);
    if (typeof body.bookTitle !== "string" || !body.bookTitle.trim() || body.bookTitle.trim().length > 120) {
      return errorResponse("책 제목은 1~120자로 입력해주세요.", 400);
    }
    if (typeof body.author !== "string" || body.author.length > 100) return errorResponse("저자 이름이 너무 깁니다.", 400);
    if (!isValidDate(body.startedOn) || !isValidDate(body.finishedOn)) return errorResponse("독서 날짜가 올바르지 않습니다.", 400);
    if (body.startedOn && body.finishedOn && body.finishedOn < body.startedOn) {
      return errorResponse("완독일은 독서 시작일보다 빠를 수 없습니다.", 400);
    }
    if (!validPageCount(body.currentPage) || !validPageCount(body.totalPages)) {
      return errorResponse("페이지 수는 0 이상의 정수로 입력해주세요.", 400);
    }
    if (body.totalPages > 0 && body.currentPage > body.totalPages) {
      return errorResponse("현재 페이지는 전체 페이지보다 클 수 없습니다.", 400);
    }
    if (typeof body.isPublic !== "boolean") return errorResponse("공개 설정 값이 올바르지 않습니다.", 400);
    if (!Number.isInteger(body.chapterCount) || body.chapterCount < 0 || body.chapterCount > MAX_CHAPTERS) {
      return errorResponse("목차 수가 올바르지 않습니다.", 400);
    }

    const memberName = body.memberName.trim();
    const bookTitle = body.bookTitle.trim();
    const chapterProgress = validateChapterProgress(body.chapterProgress);
    if (Object.keys(chapterProgress).some(function (index) { return Number(index) >= body.chapterCount; })) {
      return errorResponse("목차별 진도가 등록된 목차 수를 초과합니다.", 400);
    }
    const doneCount = Object.values(chapterProgress).filter(function (item) { return item.done; }).length;
    const progressPercent = body.finishedOn
      ? 100
      : (body.totalPages > 0
      ? Math.min(100, Math.round(body.currentPage / body.totalPages * 100))
      : (body.chapterCount > 0 ? Math.min(100, Math.round(doneCount / body.chapterCount * 100)) : 0));
    const member = await env.DB.prepare("SELECT name FROM members WHERE name = ?").bind(memberName).first();
    if (!member) return errorResponse("등록되지 않은 회원입니다. 회원 목록을 새로고침해주세요.", 404);

    const insertSql = "INSERT INTO reading_records (member_name, book_title, author, started_on, finished_on, current_page, total_pages, progress_percent, is_public, chapter_progress_json, updated_at) " +
      "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) ";
    const conflictSql = request.method === "POST"
      ? "ON CONFLICT(member_name, book_title) DO NOTHING"
      : "ON CONFLICT(member_name, book_title) DO UPDATE SET author = excluded.author, started_on = excluded.started_on, " +
        "finished_on = excluded.finished_on, current_page = excluded.current_page, total_pages = excluded.total_pages, " +
        "progress_percent = excluded.progress_percent, is_public = excluded.is_public, " +
        "chapter_progress_json = excluded.chapter_progress_json, updated_at = excluded.updated_at";
    const result = await env.DB.prepare(insertSql + conflictSql).bind(
      memberName,
      bookTitle,
      body.author.trim(),
      body.startedOn || null,
      body.finishedOn || null,
      body.currentPage,
      body.totalPages,
      progressPercent,
      body.isPublic ? 1 : 0,
      JSON.stringify(chapterProgress)
    ).run();

    const row = await env.DB.prepare("SELECT * FROM reading_records WHERE member_name = ? AND book_title = ?")
      .bind(memberName, bookTitle).first();
    const created = result.meta && result.meta.changes === 1;
    return jsonResponse({ record: normalizeRecord(row) }, request.method === "POST" && created ? 201 : 200);
  }

  return errorResponse("요청한 API 경로를 찾을 수 없습니다.", 404);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith("/api/")) return errorResponse("요청한 API 경로를 찾을 수 없습니다.", 404);
    try {
      return await handleApi(request, env, url);
    } catch (error) {
      console.error("VERY MORNING D1 API request failed:", error);
      const clientError = error instanceof Error && (
        error.message === "요청 크기가 너무 큽니다." ||
        error.message === "JSON 형식의 요청 본문이 필요합니다." ||
        error.message === "목차별 진도 형식이 올바르지 않습니다." ||
        error.message === "목차별 읽기 날짜가 올바르지 않습니다."
      );
      return errorResponse(clientError ? error.message : "데이터베이스 요청을 처리하지 못했습니다.", clientError ? 400 : 500);
    }
  }
};
