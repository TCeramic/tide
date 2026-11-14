package dev.tide.android;

import android.content.Context;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.Map;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Third-party sources for the Android client: QQ Music, Kuwo, Kugou.
 *
 * <p>These are the same unofficial endpoints the desktop provider layer uses. Search and lyrics
 * work without an account for all three; playable stream URLs need a cookie for QQ (and only work
 * for free tracks on Kugou/Kuwo). Nothing here guesses a signature: unsupported paths simply report
 * that the track is unavailable.
 */
public final class Sources {
  public static final String[] IDS = {"tx", "kw", "kg"};
  public static final String[] NAMES = {"QQ音乐", "酷我音乐", "酷狗音乐"};
  private static final String UA =
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";
  private static final String PREFS = "tide";
  private static final Map<String, String> MEDIA_MIDS = new HashMap<>();

  private Sources() {}

  public static String sourceOf(String id) {
    if (id == null) return "netease";
    int at = id.indexOf(':');
    return at <= 0 ? "netease" : id.substring(0, at);
  }

  public static String nativeId(String id) {
    if (id == null) return "";
    int at = id.indexOf(':');
    return at <= 0 ? id : id.substring(at + 1);
  }

  public static boolean isThirdParty(String id) {
    String source = sourceOf(id);
    return "tx".equals(source) || "kw".equals(source) || "kg".equals(source);
  }

  /** True when {@code source} names one of the built-in third-party providers. */
  public static boolean isSource(String source) {
    for (String id : IDS) if (id.equals(source)) return true;
    return false;
  }

  public static String nameOf(String source) {
    for (int i = 0; i < IDS.length; i++) if (IDS[i].equals(source)) return NAMES[i];
    return "网易云音乐";
  }

  public static String referer(String source) {
    if ("tx".equals(source)) return "https://y.qq.com/";
    if ("kw".equals(source)) return "https://www.kuwo.cn/";
    if ("kg".equals(source)) return "https://www.kugou.com/";
    return "https://music.163.com/";
  }

  static String cookie(Context c, String source) {
    String raw = c.getSharedPreferences(PREFS, 0).getString("cookie-" + source, "");
    return raw == null ? "" : raw.replaceAll("[\r\n]+", "").trim();
  }

  public static void saveCookie(Context c, String source, String cookie) {
    c.getSharedPreferences(PREFS, 0)
        .edit()
        .putString("cookie-" + source, cookie == null ? "" : cookie.replaceAll("[\r\n]+", "").trim())
        .apply();
  }

  public static void logout(Context c, String source) {
    c.getSharedPreferences(PREFS, 0).edit().remove("cookie-" + source).apply();
  }

  /** Login state rows for the phone UI. */
  public static JSONArray discover(Context c) throws Exception {
    JSONArray rows = new JSONArray();
    for (int i = 0; i < IDS.length; i++) {
      String id = IDS[i];
      String cookie = cookie(c, id);
      JSONObject row = new JSONObject();
      row.put("id", id).put("name", NAMES[i]).put("requiresLogin", "tx".equals(id));
      row.put("loggedIn", "tx".equals(id) ? !cookie.isEmpty() : true);
      row.put("nickname", cookie.isEmpty() ? "" : "已带 Cookie");
      rows.put(row);
    }
    return rows;
  }

  public static ArrayList<Song> search(Context c, String source, String keyword, int offset)
      throws Exception {
    if ("tx".equals(source)) return qqSearch(c, keyword, offset);
    if ("kw".equals(source)) return kuwoSearch(c, keyword, offset);
    if ("kg".equals(source)) return kugouSearch(c, keyword, offset);
    return new ArrayList<>();
  }

  /** Direct stream URL; throws with a readable message when the source needs a login. */
  public static String stream(Context c, Song s, String level) throws Exception {
    String source = sourceOf(s.id), id = nativeId(s.id);
    if ("tx".equals(source)) return qqStream(c, id, level);
    if ("kw".equals(source)) return kuwoStream(c, id, level);
    if ("kg".equals(source)) return kugouStream(c, id, level);
    return "";
  }

  public static String lyric(Context c, Song s) throws Exception {
    String source = sourceOf(s.id), id = nativeId(s.id);
    if ("tx".equals(source)) return qqLyric(c, id);
    if ("kw".equals(source)) return kuwoLyric(c, id);
    if ("kg".equals(source)) return kugouLyric(c, id);
    return "";
  }

  // ---- QQ Music ---------------------------------------------------------------------------

  private static String qqKey(String cookie) {
    for (String name : new String[] {"qm_keyst", "qqmusic_key", "music_key"}) {
      String value = cookieValue(cookie, name);
      if (!value.isEmpty()) return value;
    }
    return "";
  }

  private static String cookieValue(String cookie, String name) {
    for (String part : cookie.split(";")) {
      int at = part.indexOf('=');
      if (at <= 0) continue;
      if (part.substring(0, at).trim().equals(name)) return part.substring(at + 1).trim();
    }
    return "";
  }

  private static String qqHeaders(Context c) {
    return cookie(c, "tx");
  }

  private static ArrayList<Song> qqSearch(Context c, String keyword, int offset) throws Exception {
    int page = Math.max(0, offset) / 30 + 1;
    String url =
        "https://c.y.qq.com/soso/fcgi-bin/client_search_cp?format=json&cr=1&new_json=1&t=0&g_tk=5381&w="
            + URLEncoder.encode(keyword, "UTF-8")
            + "&p="
            + page
            + "&n=30";
    String raw = get(url, "https://y.qq.com/", qqHeaders(c));
    JSONObject body = object(raw);
    JSONObject data = body.optJSONObject("data");
    JSONObject song = data == null ? null : data.optJSONObject("song");
    JSONArray rows = song == null ? null : song.optJSONArray("list");
    ArrayList<Song> out = new ArrayList<>();
    if (rows == null) return out;
    for (int i = 0; i < rows.length(); i++) {
      JSONObject row = rows.optJSONObject(i);
      if (row == null) continue;
      String mid = text(row.optString("songmid"));
      String title = text(row.optString("name"));
      if (mid.isEmpty() || title.isEmpty()) continue;
      StringBuilder artist = new StringBuilder();
      JSONArray singers = row.optJSONArray("singer");
      if (singers != null)
        for (int k = 0; k < singers.length(); k++) {
          JSONObject singer = singers.optJSONObject(k);
          String name = singer == null ? "" : text(singer.optString("name"));
          if (name.isEmpty()) continue;
          if (artist.length() > 0) artist.append(" / ");
          artist.append(name);
        }
      JSONObject album = row.optJSONObject("album");
      String albumMid = album == null ? "" : text(album.optString("mid"));
      String cover =
          albumMid.isEmpty()
              ? ""
              : "https://y.qq.com/music/photo_new/T002R300x300M000" + albumMid + ".jpg";
      out.add(
          new Song(
              "tx:" + mid,
              title,
              artist.length() == 0 ? "未知歌手" : artist.toString(),
              "",
              cover,
              Math.round(row.optDouble("interval", 0) * 1000)));
    }
    return out;
  }

  private static String qqMediaMid(Context c, String mid) {
    String cached = MEDIA_MIDS.get(mid);
    if (cached != null) return cached;
    String value = "";
    try {
      JSONObject param = new JSONObject().put("song_mid", mid);
      JSONObject payload =
          new JSONObject()
              .put(
                  "songinfo",
                  new JSONObject()
                      .put("module", "music.pf_song_detail_svr")
                      .put("method", "get_song_detail_yqq")
                      .put("param", param));
      String raw =
          get(
              "https://u.y.qq.com/cgi-bin/musicu.fcg?format=json&data="
                  + URLEncoder.encode(payload.toString(), "UTF-8"),
              "https://y.qq.com/",
              qqHeaders(c));
      JSONObject info = object(raw).optJSONObject("songinfo");
      JSONObject data = info == null ? null : info.optJSONObject("data");
      JSONObject track = data == null ? null : data.optJSONObject("track_info");
      JSONObject file = track == null ? null : track.optJSONObject("file");
      value = file == null ? "" : text(file.optString("media_mid"));
    } catch (Exception ignored) {
    }
    if (MEDIA_MIDS.size() > 200) MEDIA_MIDS.clear();
    MEDIA_MIDS.put(mid, value);
    return value;
  }

  private static String qqLevelPrefix(String level) {
    if ("lossless".equals(level)) return "F000";
    if ("exhigh".equals(level)) return "M800";
    return "M500";
  }

  private static String qqStream(Context c, String mid, String level) throws Exception {
    String cookie = cookie(c, "tx");
    String key = qqKey(cookie);
    if (key.isEmpty()) throw new Exception("QQ 音乐需要登录：设置 → 音源 → 粘贴 Cookie");
    String mediaMid = qqMediaMid(c, mid);
    String uin = cookieValue(cookie, "uin");
    if (uin.isEmpty()) uin = cookieValue(cookie, "wxuin");
    if (uin.isEmpty()) uin = "0";
    for (String candidate : new String[] {level, "exhigh", "standard"}) {
      String suffix = "lossless".equals(candidate) ? ".flac" : ".mp3";
      String filename = qqLevelPrefix(candidate) + mid + mediaMid + suffix;
      JSONObject param =
          new JSONObject()
              .put("guid", "10000")
              .put("songmid", new JSONArray().put(mid))
              .put("songtype", new JSONArray().put(0))
              .put("uin", uin)
              .put("loginflag", 1)
              .put("platform", "20")
              .put("filename", new JSONArray().put(filename));
      JSONObject payload =
          new JSONObject()
              .put(
                  "req_0",
                  new JSONObject()
                      .put("module", "vkey.GetVkeyServer")
                      .put("method", "CgiGetVkey")
                      .put("param", param))
              .put(
                  "comm",
                  new JSONObject()
                      .put("uin", uin)
                      .put("format", "json")
                      .put("ct", 24)
                      .put("cv", 0)
                      .put("authst", key));
      try {
        String raw =
            get(
                "https://u.y.qq.com/cgi-bin/musicu.fcg?format=json&data="
                    + URLEncoder.encode(payload.toString(), "UTF-8"),
                "https://y.qq.com/",
                cookie);
        JSONObject req = object(raw).optJSONObject("req_0");
        JSONObject data = req == null ? null : req.optJSONObject("data");
        if (data == null) continue;
        JSONArray infos = data.optJSONArray("midurlinfo");
        JSONObject first = infos == null ? null : infos.optJSONObject(0);
        String purl = first == null ? "" : text(first.optString("purl"));
        if (purl.isEmpty()) continue;
        JSONArray sip = data.optJSONArray("sip");
        String host = sip == null || sip.length() == 0 ? "" : text(sip.optString(0));
        if (host.isEmpty()) host = "https://dl.stream.qqmusic.qq.com/";
        return host + purl;
      } catch (Exception ignored) {
      }
    }
    throw new Exception("QQ 音乐暂不提供该曲目（可能是会员专享）");
  }

  private static String qqLyric(Context c, String mid) throws Exception {
    String url =
        "https://c.y.qq.com/lyric/fcgi-bin/fcg_query_lyric_new.fcg?format=json&nobase64=1&g_tk=5381"
            + "&loginUin=0&hostUin=0&inCharset=utf8&outCharset=utf-8&notice=0&platform=yqq.json"
            + "&needNewCode=0&songmid="
            + URLEncoder.encode(mid, "UTF-8");
    JSONObject body = object(get(url, "https://y.qq.com/", qqHeaders(c)));
    return text(body.optString("lyric")).replace("\r", "");
  }

  // ---- Kuwo ------------------------------------------------------------------------------

  private static ArrayList<Song> kuwoSearch(Context c, String keyword, int offset) throws Exception {
    int page = Math.max(0, offset) / 30;
    String url =
        "https://search.kuwo.cn/r.s?all="
            + URLEncoder.encode(keyword, "UTF-8")
            + "&ft=music&itemset=web_2013&client=kt&pn="
            + page
            + "&rn=30&rformat=json&encoding=utf8&mobi=1&vipver=1&ver=kwplayer_ar_9.2.2.1";
    JSONObject body = object(get(url, "https://www.kuwo.cn/", cookie(c, "kw")));
    JSONArray rows = body.optJSONArray("abslist");
    ArrayList<Song> out = new ArrayList<>();
    if (rows == null) return out;
    for (int i = 0; i < rows.length(); i++) {
      JSONObject row = rows.optJSONObject(i);
      if (row == null) continue;
      String rid = text(row.optString("MUSICRID")).replaceFirst("^MUSIC_", "");
      String title = text(row.optString("NAME"));
      if (rid.isEmpty() || title.isEmpty()) continue;
      String art = text(row.optString("web_albumpic_short"));
      out.add(
          new Song(
              "kw:" + rid,
              title,
              text(row.optString("ARTIST")),
              "",
              art.isEmpty() ? "" : "https://img2.kuwo.cn/star/albumcover/" + art,
              Math.round(row.optDouble("DURATION", 0) * 1000)));
    }
    return out;
  }

  private static String kuwoStream(Context c, String rid, String level) throws Exception {
    String br = "lossless".equals(level) ? "flac" : "exhigh".equals(level) ? "320kmp3" : "192kmp3";
    String[] order = {br, "320kmp3", "192kmp3", "128kmp3"};
    for (String candidate : order) {
      String url =
          "https://antiserver.kuwo.cn/anti.s?type=convert_url&format=mp3&response=url&rid="
              + URLEncoder.encode("MUSIC_" + rid, "UTF-8")
              + "&br="
              + candidate;
      try {
        String body = get(url, "https://www.kuwo.cn/", cookie(c, "kw")).trim();
        if (body.startsWith("http") && !body.contains("antiserver")) return body;
      } catch (Exception ignored) {
      }
    }
    throw new Exception("酷我暂不提供该曲目");
  }

  private static String kuwoLyric(Context c, String rid) throws Exception {
    String url =
        "https://m.kuwo.cn/newh5/singles/songinfoandlrc?musicId="
            + URLEncoder.encode(rid, "UTF-8")
            + "&httpsStatus=1";
    JSONObject body = object(get(url, "https://m.kuwo.cn/", cookie(c, "kw")));
    JSONObject data = body.optJSONObject("data");
    JSONArray rows = data == null ? null : data.optJSONArray("lrclist");
    StringBuilder lrc = new StringBuilder();
    if (rows == null) return "";
    for (int i = 0; i < rows.length(); i++) {
      JSONObject row = rows.optJSONObject(i);
      if (row == null) continue;
      String time = text(row.optString("time"));
      if (time.isEmpty()) continue;
      if (lrc.length() > 0) lrc.append('\n');
      lrc.append('[').append(stamp(row.optDouble("time", 0))).append(']');
      lrc.append(text(row.optString("lineLyric")));
    }
    return lrc.toString();
  }

  // ---- Kugou -----------------------------------------------------------------------------

  private static ArrayList<Song> kugouSearch(Context c, String keyword, int offset) throws Exception {
    int page = Math.max(0, offset) / 30 + 1;
    String url =
        "https://songsearch.kugou.com/song_search_v2?keyword="
            + URLEncoder.encode(keyword, "UTF-8")
            + "&page="
            + page
            + "&pagesize=30&platform=WebFilter&userid=-1&clientver=&iscorrection=1"
            + "&privilege_filter=0&filter=10&area_code=1";
    JSONObject body = object(get(url, "https://www.kugou.com/", cookie(c, "kg")));
    JSONObject data = body.optJSONObject("data");
    JSONArray rows = data == null ? null : data.optJSONArray("lists");
    ArrayList<Song> out = new ArrayList<>();
    if (rows == null) return out;
    for (int i = 0; i < rows.length(); i++) {
      JSONObject row = rows.optJSONObject(i);
      if (row == null) continue;
      String hash = text(row.optString("FileHash")).toLowerCase();
      String title = text(row.optString("SongName"));
      if (hash.isEmpty() || title.isEmpty()) continue;
      String cover = text(row.optString("Image"));
      JSONObject trans = row.optJSONObject("trans_param");
      if (trans != null && !text(trans.optString("union_cover")).isEmpty())
        cover = text(trans.optString("union_cover"));
      out.add(
          new Song(
              "kg:" + hash,
              title,
              text(row.optString("SingerName")),
              "",
              cover.startsWith("http") ? cover.replace("{size}", "400") : "",
              Math.round(row.optDouble("Duration", 0) * 1000)));
    }
    return out;
  }

  private static String kugouStream(Context c, String hash, String level) throws Exception {
    String key = md5(hash + "kgcloudv2");
    String br = "lossless".equals(level) ? "sq" : "exhigh".equals(level) ? "320k" : "hq";
    for (String candidate : new String[] {br, "320k", "hq"}) {
      String url =
          "https://trackercdn.kugou.com/i/v2/?key="
              + key
              + "&hash="
              + URLEncoder.encode(hash, "UTF-8")
              + "&br="
              + candidate
              + "&appid=1005&pid=2&cmd=25&behavior=play";
      try {
        JSONObject body = object(get(url, "https://www.kugou.com/", cookie(c, "kg")));
        JSONArray urls = body.optJSONArray("url");
        String first = urls == null || urls.length() == 0 ? "" : text(urls.optString(0));
        if (first.startsWith("http")) return first;
      } catch (Exception ignored) {
      }
    }
    throw new Exception("酷狗暂不提供该曲目（免费曲可直接播放，会员曲需 Cookie）");
  }

  private static String kugouLyric(Context c, String hash) throws Exception {
    String searchUrl =
        "https://krcs.kugou.com/search?ver=1&man=yes&client=mobi&hash="
            + URLEncoder.encode(hash, "UTF-8");
    JSONObject found = object(get(searchUrl, "https://www.kugou.com/", cookie(c, "kg")));
    JSONArray candidates = found.optJSONArray("candidates");
    JSONObject candidate = candidates == null ? null : candidates.optJSONObject(0);
    if (candidate == null) return "";
    String id = text(candidate.optString("id"));
    String accesskey = text(candidate.optString("accesskey"));
    if (id.isEmpty() || accesskey.isEmpty()) return "";
    String url =
        "https://lyrics.kugou.com/download?ver=1&client=pc&fmt=lrc&charset=utf8&id="
            + URLEncoder.encode(id, "UTF-8")
            + "&accesskey="
            + URLEncoder.encode(accesskey, "UTF-8");
    JSONObject body = object(get(url, "https://www.kugou.com/", cookie(c, "kg")));
    return decodeBase64(text(body.optString("content"))).replace("\r", "");
  }

  // ---- helpers ---------------------------------------------------------------------------

  private static String get(String url, String referer, String cookie) throws Exception {
    HttpURLConnection link = (HttpURLConnection) new URL(url).openConnection();
    link.setConnectTimeout(12000);
    link.setReadTimeout(12000);
    link.setRequestProperty("User-Agent", UA);
    link.setRequestProperty("Accept-Encoding", "identity");
    if (referer != null) link.setRequestProperty("Referer", referer);
    if (cookie != null && !cookie.isEmpty()) link.setRequestProperty("Cookie", cookie);
    int code = link.getResponseCode();
    InputStream in = code >= 400 ? link.getErrorStream() : link.getInputStream();
    if (in == null) return "";
    ByteArrayOutputStream out = new ByteArrayOutputStream();
    byte[] buf = new byte[8192];
    int n;
    while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
    in.close();
    link.disconnect();
    return new String(out.toByteArray(), StandardCharsets.UTF_8);
  }

  private static JSONObject object(String raw) throws Exception {
    if (raw == null) return new JSONObject();
    int start = raw.indexOf('{');
    int end = raw.lastIndexOf('}');
    if (start < 0 || end <= start) return new JSONObject();
    String body = raw.substring(start, end + 1);
    try {
      return new JSONObject(body);
    } catch (Exception ignored) {
      return new JSONObject(relaxed(body));
    }
  }

  /** Kuwo answers with a JavaScript object literal, so quotes are normalised first. */
  private static String relaxed(String raw) {
    StringBuilder out = new StringBuilder(raw.length() + 16);
    char quote = 0;
    for (int i = 0; i < raw.length(); i++) {
      char ch = raw.charAt(i);
      if (quote == 0) {
        if (ch == '\'') {
          quote = '\'';
          out.append('"');
        } else if (ch == '"') {
          quote = '"';
          out.append('"');
        } else out.append(ch);
      } else if (ch == '\\' && i + 1 < raw.length()) {
        char next = raw.charAt(++i);
        out.append('\\').append(next);
      } else if (ch == quote) {
        quote = 0;
        out.append('"');
      } else if (ch == '"') {
        out.append("\\\"");
      } else out.append(ch);
    }
    return out.toString();
  }

  private static String stamp(double seconds) {
    long total = Math.max(0, Math.round(seconds * 1000));
    long min = total / 60000;
    long sec = (total % 60000) / 1000;
    long cent = (total % 1000) / 10;
    return String.format(java.util.Locale.US, "%02d:%02d.%02d", min, sec, cent);
  }

  static String md5(String value) throws Exception {
    MessageDigest digest = MessageDigest.getInstance("MD5");
    byte[] bytes = digest.digest(value.getBytes(StandardCharsets.UTF_8));
    StringBuilder out = new StringBuilder(bytes.length * 2);
    for (byte b : bytes) out.append(String.format(java.util.Locale.US, "%02x", b));
    return out.toString();
  }

  private static String decodeBase64(String value) {
    try {
      return new String(android.util.Base64.decode(value, android.util.Base64.DEFAULT), StandardCharsets.UTF_8);
    } catch (Exception ignored) {
      return "";
    }
  }

  private static String text(String value) {
    return value == null ? "" : value.replace("&#39;", "'").replace("&quot;", "\"").replace("&amp;", "&").trim();
  }
}
