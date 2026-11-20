import 'dotenv/config';
import http from 'http';
import mongoose from 'mongoose';
import cron from 'node-cron';
import { Bot } from 'grammy';
import Task from './models/Task.js';
import BusySlot from './models/BusySlot.js';
import { processUserMessage } from './services/aiService.js';

const bot = new Bot(process.env.TELEGRAM_BOT_TOKEN);
const MY_CHAT_ID = Number(process.env.MY_CHAT_ID || process.env.TELEGRAM_CHAT_ID);

mongoose
  .connect(process.env.MONGODB_URI || process.env.MONGO_URI)
  .then(() => console.log('✅ Đã kết nối thành công tới MongoDB!'))
  .catch((err) => console.error('❌ Lỗi kết nối MongoDB:', err));

function formatTimeVN(dateObj) {
  return new Date(dateObj).toLocaleTimeString('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatDateTimeVN(dateObj) {
  return new Date(dateObj).toLocaleString('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    hour: '2-digit',
    minute: '2-digit',
    day: '2-digit',
    month: '2-digit',
  });
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function sendAlarmBurst(chatId, alertLines, finalMessage, replyMarkup = null) {
  for (const line of alertLines) {
    await bot.api.sendMessage(chatId, line, { parse_mode: 'Markdown' });
    await sleep(4000);
  }
  const options = { parse_mode: 'Markdown' };
  if (replyMarkup) {
    options.reply_markup = replyMarkup;
  }
  await bot.api.sendMessage(chatId, finalMessage, options);
}

bot.use(async (ctx, next) => {
  if (ctx.from?.id !== MY_CHAT_ID) {
    console.log(`⚠️ Người lạ truy cập bị chặn: ${ctx.from?.id}`);
    return;
  }
  await next();
});

bot.on('message:text', async (ctx) => {
  const text = ctx.message.text.trim();

  if (text === '/start') {
    await ctx.reply(
      '👋 Chào Hoàng! Trợ lý lịch trình cá nhân đã sẵn sàng.\n\n' +
        'Bạn có thể nhắn tự nhiên cho tôi:\n' +
        '• _"Tuần này tôi làm ca tối thứ 3, 5, 7 từ 17h đến 22h"_\n' +
        '• _"Chia giúp tôi việc viết báo cáo thực tập thành 4 buổi, mỗi buổi 1 tiếng"_\n' +
        '• _"Dời lịch hôm nay sang ngày mai"_\n' +
        '• _"Xóa ca làm KFC ngày mai"_\n\n' +
        'Các lệnh xem nhanh:\n' +
        '/today — Lịch trình hôm nay\n' +
        '/tomorrow — Lịch trình ngày mai\n' +
        '/all — Tất cả công việc đang chờ\n' +
        '/busy — Danh sách lịch bận cố định',
      { parse_mode: 'Markdown' }
    );
    return;
  }

  if (text === '/today') {
    const todayStr = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' });
    const startOfDay = new Date(`${todayStr}T00:00:00+07:00`);
    const endOfDay = new Date(`${todayStr}T23:59:59.999+07:00`);

    const [tasks, busyList] = await Promise.all([
      Task.find({
        status: 'pending',
        scheduledStart: { $gte: startOfDay, $lte: endOfDay },
      }),
      BusySlot.find({
        startTime: { $lte: endOfDay },
        endTime: { $gte: startOfDay },
      }),
    ]);

    const timeline = [
      ...tasks.map((t) => ({
        time: new Date(t.scheduledStart),
        text: `📌 *${formatTimeVN(t.scheduledStart)}* (${t.durationMinutes}p) — ${t.title}`,
      })),
      ...busyList.map((b) => ({
        time: new Date(b.startTime),
        text: `⛔ *${formatTimeVN(b.startTime)} ➔ ${formatTimeVN(b.endTime)}* — ${b.title}`,
      })),
    ].sort((a, b) => a.time - b.time);

    if (timeline.length === 0) {
      await ctx.reply('🎉 Hôm nay bạn không có công việc hay lịch bận nào!');
      return;
    }

    const listText = timeline.map((item, idx) => `${idx + 1}. ${item.text}`).join('\n');
    await ctx.reply(
      `📅 *Lịch trình hôm nay (${todayStr.split('-').reverse().join('/')}):*\n\n${listText}`,
      { parse_mode: 'Markdown' }
    );
    return;
  }

  if (text === '/tomorrow') {
    const tomorrowDate = new Date(Date.now() + 24 * 60 * 60 * 1000);
    const tomorrowStr = tomorrowDate.toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' });
    const startOfTomorrow = new Date(`${tomorrowStr}T00:00:00+07:00`);
    const endOfTomorrow = new Date(`${tomorrowStr}T23:59:59.999+07:00`);

    const [tasks, busyList] = await Promise.all([
      Task.find({
        status: 'pending',
        scheduledStart: { $gte: startOfTomorrow, $lte: endOfTomorrow },
      }),
      BusySlot.find({
        startTime: { $lte: endOfTomorrow },
        endTime: { $gte: startOfTomorrow },
      }),
    ]);

    const timeline = [
      ...tasks.map((t) => ({
        time: new Date(t.scheduledStart),
        text: `📌 *${formatTimeVN(t.scheduledStart)}* (${t.durationMinutes}p) — ${t.title}`,
      })),
      ...busyList.map((b) => ({
        time: new Date(b.startTime),
        text: `⛔ *${formatTimeVN(b.startTime)} ➔ ${formatTimeVN(b.endTime)}* — ${b.title}`,
      })),
    ].sort((a, b) => a.time - b.time);

    if (timeline.length === 0) {
      await ctx.reply('🎉 Ngày mai bạn chưa có ca làm hay đầu việc nào được lên lịch!');
      return;
    }

    const listText = timeline.map((item, idx) => `${idx + 1}. ${item.text}`).join('\n');
    await ctx.reply(
      `📅 *Lịch trình ngày mai (${tomorrowStr.split('-').reverse().join('/')}) để cài báo thức:*\n\n${listText}`,
      { parse_mode: 'Markdown' }
    );
    return;
  }

  if (text === '/all') {
    const tasks = await Task.find({ status: 'pending' }).sort({ scheduledStart: 1 });
    if (tasks.length === 0) {
      await ctx.reply('🎉 Bạn đã hoàn thành hết tất cả công việc!');
      return;
    }
    const listText = tasks
      .map(
        (t, idx) =>
          `${idx + 1}. *${t.title}*\n   🕒 ${formatDateTimeVN(t.scheduledStart)} (${t.durationMinutes} phút)`
      )
      .join('\n\n');
    await ctx.reply(`📋 *Danh sách công việc đang chờ:*\n\n${listText}`, {
      parse_mode: 'Markdown',
    });
    return;
  }

  if (text === '/busy') {
    const now = new Date();
    const busyList = await BusySlot.find({ endTime: { $gte: now } }).sort({ startTime: 1 });
    if (busyList.length === 0) {
      await ctx.reply('📭 Hiện chưa có lịch bận nào sắp tới.');
      return;
    }
    const listText = busyList
      .map(
        (b, idx) =>
          `${idx + 1}. *${b.title}*\n   ⛔ ${formatDateTimeVN(b.startTime)} ➔ ${formatTimeVN(b.endTime)}`
      )
      .join('\n\n');
    await ctx.reply(`🗓 *Lịch bận cố định sắp tới:*\n\n${listText}`, {
      parse_mode: 'Markdown',
    });
    return;
  }

  const waitingMsg = await ctx.reply('⏳ _Đang phân tích và đối chiếu lịch trình..._', {
    parse_mode: 'Markdown',
  });

  try {
    const now = new Date();
    const existingTasks = await Task.find({ status: 'pending' }).sort({ scheduledStart: 1 });
    const busySlots = await BusySlot.find({ endTime: { $gte: now } }).sort({ startTime: 1 });

    const aiResult = await processUserMessage(text, existingTasks, busySlots);

    if (Array.isArray(aiResult.busySlotsToCreate) && aiResult.busySlotsToCreate.length > 0) {
      for (const slot of aiResult.busySlotsToCreate) {
        await BusySlot.create({
          title: slot.title,
          startTime: new Date(slot.startTimeISO),
          endTime: new Date(slot.endTimeISO),
        });
      }
    }

    if (Array.isArray(aiResult.busySlotsToUpdate) && aiResult.busySlotsToUpdate.length > 0) {
      for (const upd of aiResult.busySlotsToUpdate) {
        if (!mongoose.Types.ObjectId.isValid(upd.busySlotId)) continue;
        const updateData = {
          startTime: new Date(upd.newStartTimeISO),
          endTime: new Date(upd.newEndTimeISO),
          isReminded60m: false,
          isReminded30m: false,
        };
        if (upd.newTitle) updateData.title = upd.newTitle;
        await BusySlot.findByIdAndUpdate(upd.busySlotId, updateData);
      }
    }

    if (Array.isArray(aiResult.tasksToCreate) && aiResult.tasksToCreate.length > 0) {
      for (const t of aiResult.tasksToCreate) {
        await Task.create({
          title: t.title,
          parentGoal: t.parentGoal || '',
          guidance: t.guidance || '',
          scheduledStart: new Date(t.scheduledStartISO),
          durationMinutes: t.durationMinutes || 60,
          deadline: t.deadlineISO ? new Date(t.deadlineISO) : undefined,
        });
      }
    }

    if (Array.isArray(aiResult.tasksToUpdate) && aiResult.tasksToUpdate.length > 0) {
      for (const upd of aiResult.tasksToUpdate) {
        if (!mongoose.Types.ObjectId.isValid(upd.taskId)) continue;
        const updateData = {
          scheduledStart: new Date(upd.newScheduledStartISO),
          isReminded60m: false,
          isReminded30m: false,
        };
        if (upd.newTitle) updateData.title = upd.newTitle;
        await Task.findByIdAndUpdate(upd.taskId, updateData);
      }
    }

    let totalDeleted = 0;

    if (Array.isArray(aiResult.taskIdsToDelete) && aiResult.taskIdsToDelete.length > 0) {
      const validTaskIds = aiResult.taskIdsToDelete.filter((id) =>
        mongoose.Types.ObjectId.isValid(id)
      );
      if (validTaskIds.length > 0) {
        const res = await Task.deleteMany({ _id: { $in: validTaskIds } });
        totalDeleted += res.deletedCount || 0;
      }
    }

    if (Array.isArray(aiResult.busySlotIdsToDelete) && aiResult.busySlotIdsToDelete.length > 0) {
      const validBusyIds = aiResult.busySlotIdsToDelete.filter((id) =>
        mongoose.Types.ObjectId.isValid(id)
      );
      if (validBusyIds.length > 0) {
        const res = await BusySlot.deleteMany({ _id: { $in: validBusyIds } });
        totalDeleted += res.deletedCount || 0;
      }
    }

    let finalReply = aiResult.replyMessage || '✅ Đã cập nhật lịch trình!';
    if (aiResult.action === 'delete' && totalDeleted === 0) {
      finalReply =
        '⚠️ Tôi không tìm thấy công việc hay ca làm nào khớp trong dữ liệu để xóa. Bạn kiểm tra lại bằng /today hoặc /tomorrow giúp tôi nhé!';
    }

    await ctx.api.editMessageText(ctx.chat.id, waitingMsg.message_id, finalReply);
  } catch (error) {
    console.error('Lỗi xử lý AI:', error);
    await ctx.api.editMessageText(
      ctx.chat.id,
      waitingMsg.message_id,
      '❌ Có lỗi xảy ra khi kết nối AI. Bạn thử nhắn lại giúp tôi nhé!'
    );
  }
});

bot.on('callback_query:data', async (ctx) => {
  const data = ctx.callbackQuery.data;
  const [action, taskId] = data.split(':');

  const task = await Task.findById(taskId);
  if (!task) {
    await ctx.answerCallbackQuery({ text: 'Công việc này không còn tồn tại!' });
    return;
  }

  if (action === 'done') {
    task.status = 'completed';
    await task.save();
    await ctx.editMessageText(`✅ *Đã hoàn thành:* ${task.title}`, { parse_mode: 'Markdown' });
    await ctx.answerCallbackQuery({ text: 'Tuyệt vời! Đã đánh dấu xong.' });
  } else if (action === 'delay1h') {
    task.scheduledStart = new Date(task.scheduledStart.getTime() + 60 * 60 * 1000);
    task.isReminded60m = false;
    task.isReminded30m = false;
    await task.save();
    await ctx.editMessageText(
      `⏳ *Đã dời 1 tiếng:* ${task.title}\n🕒 Giờ mới: ${formatDateTimeVN(task.scheduledStart)}`,
      { parse_mode: 'Markdown' }
    );
    await ctx.answerCallbackQuery({ text: 'Đã lùi lịch thêm 1 tiếng!' });
  } else if (action === 'tomorrow') {
    task.scheduledStart = new Date(task.scheduledStart.getTime() + 24 * 60 * 60 * 1000);
    task.isReminded60m = false;
    task.isReminded30m = false;
    await task.save();
    await ctx.editMessageText(
      `📅 *Đã dời sang ngày mai:* ${task.title}\n🕒 Giờ mới: ${formatDateTimeVN(task.scheduledStart)}`,
      { parse_mode: 'Markdown' }
    );
    await ctx.answerCallbackQuery({ text: 'Đã chuyển sang ngày mai!' });
  }
});

// CRONJOB 1: NHẮC 2 NẤC (60 PHÚT & BÁO THỨC DỒN DẬP 4 NHỊP TRƯỚC 30 PHÚT)
cron.schedule('* * * * *', async () => {
  const now = new Date();
  const thirtyMinutesLater = new Date(now.getTime() + 30 * 60 * 1000);
  const sixtyMinutesLater = new Date(now.getTime() + 60 * 60 * 1000);

  // --- A. NHẮC CÔNG VIỆC (TASK) ---
  const tasks60m = await Task.find({
    status: 'pending',
    isReminded60m: false,
    scheduledStart: { $gt: thirtyMinutesLater, $lte: sixtyMinutesLater },
  });

  for (const task of tasks60m) {
    task.isReminded60m = true;
    await task.save();

    const message =
      `⏳ *Nhắc trước 1 tiếng (${formatTimeVN(task.scheduledStart)}):*\n` +
      `📌 *${task.title}* (${task.durationMinutes} phút)\n` +
      (task.guidance ? `💡 _Gợi ý: ${task.guidance}_` : '');

    await bot.api.sendMessage(MY_CHAT_ID, message, {
      parse_mode: 'Markdown',
      reply_markup: {
        inline_keyboard: [
          [
            { text: '✅ Hoàn thành', callback_data: `done:${task._id}` },
            { text: '⏳ Dời 1 tiếng', callback_data: `delay1h:${task._id}` },
            { text: '📅 Dời sang mai', callback_data: `tomorrow:${task._id}` },
          ],
        ],
      },
    });
  }

  const tasks30m = await Task.find({
    status: 'pending',
    isReminded30m: false,
    scheduledStart: { $gte: now, $lte: thirtyMinutesLater },
  });

  for (const task of tasks30m) {
    task.isReminded30m = true;
    task.isReminded60m = true;
    await task.save();

    const alertLines = [
      `🚨 *BÁO THỨC LỊCH TRÌNH!*`,
      `⏰ *Còn 30 phút nữa tới giờ (${formatTimeVN(task.scheduledStart)})!*`,
      `🔔 *Chuẩn bị mở máy làm việc thôi Hoàng ơi!*`,
    ];

    const finalMessage =
      `📌 *${task.title}* (${task.durationMinutes} phút)\n` +
      `👉 Bấm xác nhận bên dưới để tắt nhắc nhở nhé!`;

    const replyMarkup = {
      inline_keyboard: [
        [
          { text: '✅ Hoàn thành', callback_data: `done:${task._id}` },
          { text: '⏳ Dời 1 tiếng', callback_data: `delay1h:${task._id}` },
          { text: '📅 Dời sang mai', callback_data: `tomorrow:${task._id}` },
        ],
      ],
    };

    await sendAlarmBurst(MY_CHAT_ID, alertLines, finalMessage, replyMarkup);
  }

  // --- B. NHẮC CA LÀM / LỊCH BẬN (BUSY SLOT) ---
  const busy60m = await BusySlot.find({
    isReminded60m: false,
    startTime: { $gt: thirtyMinutesLater, $lte: sixtyMinutesLater },
  });

  for (const busy of busy60m) {
    busy.isReminded60m = true;
    await busy.save();

    await bot.api.sendMessage(
      MY_CHAT_ID,
      `⏳ *Nhắc trước 1 tiếng (${formatTimeVN(busy.startTime)}):*\n⛔ *${busy.title}* (đến ${formatTimeVN(busy.endTime)})\n👉 Sắp xếp chuẩn bị đồ đạc đi làm nhé!`,
      { parse_mode: 'Markdown' }
    );
  }

  const busy30m = await BusySlot.find({
    isReminded30m: false,
    startTime: { $gte: now, $lte: thirtyMinutesLater },
  });

  for (const busy of busy30m) {
    busy.isReminded30m = true;
    busy.isReminded60m = true;
    await busy.save();

    const alertLines = [
      `🚨 *BÁO THỨC CA LÀM VIỆC!*`,
      `⏰ *Còn 30 phút nữa vào ca (${formatTimeVN(busy.startTime)})!*`,
      `🛵 *Thay đồ, kiểm tra xe và xuất phát thôi!*`,
    ];

    const finalMessage = `⛔ *${busy.title}* (đến ${formatTimeVN(busy.endTime)})`;

    await sendAlarmBurst(MY_CHAT_ID, alertLines, finalMessage);
  }
});

// CRONJOB 2: TỰ ĐỘNG GỬI LỊCH TRÌNH NGÀY MAI LÚC 22:00 TỐI (GIỜ VIỆT NAM)
cron.schedule(
  '0 22 * * *',
  async () => {
    const tomorrowDate = new Date(Date.now() + 24 * 60 * 60 * 1000);
    const tomorrowStr = tomorrowDate.toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' });
    const startOfTomorrow = new Date(`${tomorrowStr}T00:00:00+07:00`);
    const endOfTomorrow = new Date(`${tomorrowStr}T23:59:59.999+07:00`);

    const [tasks, busyList] = await Promise.all([
      Task.find({
        status: 'pending',
        scheduledStart: { $gte: startOfTomorrow, $lte: endOfTomorrow },
      }),
      BusySlot.find({
        startTime: { $lte: endOfTomorrow },
        endTime: { $gte: startOfTomorrow },
      }),
    ]);

    const timeline = [
      ...tasks.map((t) => ({
        time: new Date(t.scheduledStart),
        text: `📌 *${formatTimeVN(t.scheduledStart)}* (${t.durationMinutes}p) — ${t.title}`,
      })),
      ...busyList.map((b) => ({
        time: new Date(b.startTime),
        text: `⛔ *${formatTimeVN(b.startTime)} ➔ ${formatTimeVN(b.endTime)}* — ${b.title}`,
      })),
    ].sort((a, b) => a.time - b.time);

    const titleDate = tomorrowStr.split('-').reverse().join('/');
    if (timeline.length === 0) {
      await bot.api.sendMessage(
        MY_CHAT_ID,
        `🌙 *Lịch trình ngày mai (${titleDate}):*\n🎉 Ngày mai bạn chưa có ca làm hay công việc cố định nào. Ngủ ngon nhé!`,
        { parse_mode: 'Markdown' }
      );
      return;
    }

    const listText = timeline.map((item, idx) => `${idx + 1}. ${item.text}`).join('\n');
    await bot.api.sendMessage(
      MY_CHAT_ID,
      `🌙 *Lịch trình ngày mai (${titleDate}) để bạn cài báo thức:*\n\n${listText}`,
      { parse_mode: 'Markdown' }
    );
  },
  { timezone: 'Asia/Ho_Chi_Minh' }
);

const PORT = process.env.PORT || 3000;
http
  .createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Telegram Personal Assistant Bot is running!');
  })
  .listen(PORT, () => {
    console.log(`🌐 HTTP Healthcheck server đang chạy tại port ${PORT}`);
  });

bot.start();
console.log('🤖 Bot Telegram đã khởi động thành công!');