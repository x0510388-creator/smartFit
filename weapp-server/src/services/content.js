// 媒体上传、课程播放进度与课程管理服务
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const config = require('../config');
const { db, transaction } = require('../db');
const { bad, notFound, forbidden } = require('../errors');
const { V, MIME_TYPES, sniffUpload } = require('../security');
const logger = require('../logger');

const uploadMedia = transaction((ctx, body = {}) => {
  const ext = V.str(body.ext || 'mp4', '文件类型', { max: 10 }).toLowerCase().replace(/^\./, '');
  if (!MIME_TYPES['.' + ext]) throw bad('不支持的文件类型');
  const base64 = String(body.base64 || '');
  if (!/^[A-Za-z0-9+/=\r\n]+$/.test(base64)) throw bad('文件内容格式错误');
  const buffer = Buffer.from(base64, 'base64');
  if (!buffer.length) throw bad('文件内容为空');
  if (buffer.length > config.maxUploadBytes) throw bad('文件超过 12MB，请把大文件直接复制到 uploads 目录后绑定');
  if (!sniffUpload(buffer, ext)) throw bad('文件内容与扩展名不匹配，已拒绝上传');
  const name = crypto.randomBytes(8).toString('hex') + '.' + ext;
  fs.writeFileSync(path.join(config.uploadDir, name), buffer);
  logger.audit(db, ctx, 'media.upload', 'media', name, { ext, size: buffer.length });
  return { url: '/media/' + name, size: buffer.length, mime: MIME_TYPES['.' + ext] };
});

const setVideoSource = transaction((ctx, id, body = {}) => {
  if (ctx.role !== 'admin') throw forbidden('仅管理员可修改课程视频源');
  const videoUrl = V.str(body.video_url, '视频地址', { min: 1, max: 300 });
  if (!/^\/media\/[a-zA-Z0-9._-]+$/.test(videoUrl) && !/^https?:\/\//.test(videoUrl)) {
    throw bad('视频地址必须是 /media/ 下的上传文件或 http(s) 地址');
  }
  if (videoUrl.startsWith('/media/') && !fs.existsSync(path.join(config.uploadDir, videoUrl.slice('/media/'.length)))) {
    throw notFound('媒体文件不存在');
  }
  const changed = db.prepare('UPDATE videos SET video_url = ? WHERE id = ?').run(videoUrl, id).changes;
  if (changed !== 1) throw notFound('课程不存在');
  logger.audit(db, ctx, 'video.source', 'video', id, { videoUrl });
  return db.prepare('SELECT * FROM videos WHERE id = ?').get(id);
});

const saveProgress = transaction((ctx, videoId, body = {}) => {
  const video = db.prepare('SELECT id FROM videos WHERE id = ? AND enabled = 1').get(videoId);
  if (!video) throw notFound('课程不存在');
  const positionSec = V.int(body.position_sec || 0, '播放位置', { min: 0, max: 86400 });
  const durationSec = V.int(body.duration_sec || 0, '视频时长', { min: 0, max: 86400 });
  const completed = body.completed ? 1 : 0;
  db.prepare(`
    INSERT INTO video_progress (openid, video_id, position_sec, duration_sec, completed, updated_at)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(openid, video_id) DO UPDATE SET
      position_sec = excluded.position_sec, duration_sec = excluded.duration_sec,
      completed = MAX(video_progress.completed, excluded.completed), updated_at = excluded.updated_at
  `).run(ctx.openid, videoId, positionSec, durationSec, completed, Date.now());
  return db.prepare('SELECT * FROM video_progress WHERE openid = ? AND video_id = ?').get(ctx.openid, videoId);
});

function listProgress(ctx) {
  return db.prepare('SELECT * FROM video_progress WHERE openid = ? ORDER BY updated_at DESC').all(ctx.openid);
}

module.exports = { uploadMedia, setVideoSource, saveProgress, listProgress };
