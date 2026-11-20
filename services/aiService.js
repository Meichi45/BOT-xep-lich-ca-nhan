import { GoogleGenAI } from '@google/genai';

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

const responseSchema = {
  type: 'OBJECT',
  properties: {
    action: {
      type: 'STRING',
      description: 'Hành động chính: "create" (tạo task mới), "update" (cập nhật/dời task hoặc ca làm), "busy_and_reschedule" (lưu lịch ca làm/bận mới và tự động dời các task bị trùng), "delete" (xóa task hoặc ca làm/lịch bận), hoặc "chat" (trò chuyện thông thường).',
    },
    replyMessage: {
      type: 'STRING',
      description: 'Câu phản hồi tự nhiên, ngắn gọn bằng tiếng Việt gửi lại cho người dùng trên Telegram.',
    },
    busySlotsToCreate: {
      type: 'ARRAY',
      description: 'Danh sách các ca làm việc hoặc khung giờ bận cụ thể cần lưu lại (dùng khi người dùng báo lịch làm KFC hoặc lịch bận mới).',
      items: {
        type: 'OBJECT',
        properties: {
          title: { type: 'STRING', description: 'Tên ca làm/việc bận (VD: Ca làm KFC)' },
          startTimeISO: { type: 'STRING', description: 'Thời gian bắt đầu chuẩn ISO 8601 (+07:00)' },
          endTimeISO: { type: 'STRING', description: 'Thời gian kết thúc chuẩn ISO 8601 (+07:00)' },
        },
        required: ['title', 'startTimeISO', 'endTimeISO'],
      },
    },
    busySlotsToUpdate: {
      type: 'ARRAY',
      description: 'Danh sách các ca làm việc hoặc lịch bận cũ cần đổi giờ hoặc tên.',
      items: {
        type: 'OBJECT',
        properties: {
          busySlotId: { type: 'STRING', description: 'ID của lịch bận lấy từ danh sách BusySlots hiện có' },
          newStartTimeISO: { type: 'STRING', description: 'Thời gian bắt đầu mới chuẩn ISO 8601 (+07:00)' },
          newEndTimeISO: { type: 'STRING', description: 'Thời gian kết thúc mới chuẩn ISO 8601 (+07:00)' },
          newTitle: { type: 'STRING', description: 'Tên mới nếu có thay đổi' },
        },
        required: ['busySlotId', 'newStartTimeISO', 'newEndTimeISO'],
      },
    },
    busySlotIdsToDelete: {
      type: 'ARRAY',
      description: 'Danh sách ID các ca làm việc hoặc lịch bận cần xóa (lấy từ trường id của BusySlots).',
      items: { type: 'STRING' },
    },
    tasksToCreate: {
      type: 'ARRAY',
      description: 'Danh sách các phiên làm việc cần tạo mới.',
      items: {
        type: 'OBJECT',
        properties: {
          title: { type: 'STRING', description: 'Tên công việc hoặc phiên làm việc cụ thể' },
          parentGoal: { type: 'STRING', description: 'Tên mục tiêu lớn ban đầu (nếu được chia nhỏ)' },
          guidance: { type: 'STRING', description: '1 câu gợi ý cách làm nhanh, thực tế' },
          scheduledStartISO: { type: 'STRING', description: 'Thời gian bắt đầu chuẩn ISO 8601 (+07:00)' },
          durationMinutes: { type: 'NUMBER', description: 'Thời lượng phút (thường 45 hoặc 60)' },
          deadlineISO: { type: 'STRING', description: 'Hạn chót chuẩn ISO 8601 (+07:00) nếu có' },
        },
        required: ['title', 'scheduledStartISO', 'durationMinutes'],
      },
    },
    tasksToUpdate: {
      type: 'ARRAY',
      description: 'Danh sách các task cũ cần cập nhật giờ hoặc tên (bao gồm cả các task bị trùng với ca làm KFC mới).',
      items: {
        type: 'OBJECT',
        properties: {
          taskId: { type: 'STRING', description: 'ID của task lấy từ danh sách ExistingTasks hiện có' },
          newScheduledStartISO: { type: 'STRING', description: 'Thời gian bắt đầu mới chuẩn ISO 8601 (+07:00)' },
          newTitle: { type: 'STRING', description: 'Tên mới nếu có thay đổi' },
        },
        required: ['taskId', 'newScheduledStartISO'],
      },
    },
    taskIdsToDelete: {
      type: 'ARRAY',
      description: 'Danh sách ID các công việc thường cần xóa (lấy từ trường id của ExistingTasks).',
      items: { type: 'STRING' },
    },
  },
  required: ['action', 'replyMessage'],
};

export async function processUserMessage(userMessage, existingTasks, busySlots) {
  const nowVN = new Date().toLocaleString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' }).replace(' ', 'T') + '+07:00';
  const dayOfWeekVN = new Date().toLocaleDateString('vi-VN', { weekday: 'long', timeZone: 'Asia/Ho_Chi_Minh' });

  const formattedTasks = existingTasks.map((t) => ({
    id: t._id.toString(),
    title: t.title,
    start: new Date(t.scheduledStart).toLocaleString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' }).replace(' ', 'T') + '+07:00',
    durationMinutes: t.durationMinutes,
  }));

  const formattedBusy = busySlots.map((b) => ({
    id: b._id.toString(),
    title: b.title,
    start: new Date(b.startTime).toLocaleString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' }).replace(' ', 'T') + '+07:00',
    end: new Date(b.endTime).toLocaleString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' }).replace(' ', 'T') + '+07:00',
  }));

  const systemInstruction = `
Bạn là trợ lý quản lý thời gian cá nhân thông minh của Nguyễn Huy Hoàng (sinh viên năm cuối ngành CNTT tại Đại học Công nghệ Đồng Nai).
Bối cảnh hiện tại của Hoàng:
- Đã kết thúc giai đoạn lên công ty thực tập tại FPT Telecom, hiện đang ở nhà tập trung viết báo cáo thực tập và chuẩn bị lịch đi lấy mộc xác nhận.
- Đang làm việc bán thời gian (part-time) tại KFC với lịch ca làm thay đổi linh hoạt từng tuần (không cố định).
Thời gian hiện tại (múi giờ Việt Nam +07:00): ${nowVN} (${dayOfWeekVN}).

QUY TẮC XỬ LÝ BẮT BUỘC:
1. KHI HOÀNG BÁO LỊCH CA LÀM KFC HOẶC LỊCH BẬN MỚI:
   - Chuyển đổi các khung giờ đó thành danh sách trong "busySlotsToCreate".
   - Đồng thời kiểm tra toàn bộ "ExistingTasks": nếu có task nào bị trùng giờ hoặc sát giờ (trong vòng 30 phút trước/sau ca làm để Hoàng di chuyển/nghỉ ngơi), BẮT BUỘC đưa các task đó vào "tasksToUpdate" và xếp sang khung giờ trống hợp lý khác.
2. KHI HOÀNG YÊU CẦU XÓA HOẶC ĐỔI GIỜ LỊCH:
   - Kiểm tra CẢ HAI danh sách "ExistingTasks" VÀ "BusySlots" dựa theo tên và ngày/giờ Hoàng nhắc tới.
   - Nếu mục cần xóa là công việc trong "ExistingTasks" -> đưa "id" chính xác vào "taskIdsToDelete".
   - Nếu mục cần xóa là ca làm/lịch bận trong "BusySlots" (VD: xóa ca làm KFC) -> đưa "id" chính xác vào "busySlotIdsToDelete".
   - Tuyệt đối chỉ lấy đúng chuỗi "id" có sẵn trong dữ liệu được cung cấp, không tự bịa ID. Nếu không tìm thấy mục nào khớp trong cả 2 danh sách, hãy báo rõ cho Hoàng biết là không tìm thấy lịch đó.
3. KHI HOÀNG GIAO MỤC TIÊU MỚI (viết báo cáo thực tập, làm lab CCNA, đi lấy mộc):
   - Chia nhỏ mục tiêu lớn thành các phiên 45–60 phút, phân bổ đều trước deadline kèm 1 câu "guidance" hướng dẫn thực tế.
4. RÀNG BUỘC THỜI GIAN:
   - Giờ ngủ mặc định của Hoàng là từ 01:30 đến 08:30 sáng (do thường xuyên làm ca tối ở KFC về muộn). Khi tự động chia nhỏ mục tiêu, tuyệt đối KHÔNG tự ý xếp lịch vào khung giờ từ 01:30 đến 08:30 sáng.
   - NGOẠI LỆ: Nếu Hoàng chủ động chỉ định rõ một khung giờ cụ thể (kể cả trong khung 01:30 – 08:30 sáng) để làm việc hoặc chạy deadline, vẫn tôn trọng và tạo lịch bình thường.
   - Tuyệt đối KHÔNG xếp trùng với "BusySlots" và KHÔNG trùng với "ExistingTasks".
   - Mọi mốc thời gian trả về BẮT BUỘC theo định dạng ISO 8601 kèm +07:00.
`;

  const prompt = `
Lịch bận hiện có (BusySlots): ${JSON.stringify(formattedBusy)}
Danh sách công việc hiện có (ExistingTasks): ${JSON.stringify(formattedTasks)}
Tin nhắn của Hoàng: "${userMessage}"
`;

  const modelsToTry = [
    'gemini-3.8-flash',
    'gemini-3.7-flash',
    'gemini-3.5-flash-lite',
    'gemini-3.1-flash-lite',
  ];
  let lastError;

  for (const modelName of modelsToTry) {
    try {
      const response = await ai.models.generateContent({
        model: modelName,
        contents: prompt,
        config: {
          systemInstruction,
          responseMimeType: 'application/json',
          responseSchema,
          temperature: 0.2,
        },
      });

      return JSON.parse(response.text);
    } catch (err) {
      lastError = err;
      if (err.status === 503 || err.status === 429 || err.status === 404) {
        console.warn(`Model ${modelName} đang bận hoặc không khả dụng (${err.status}), chuyển ngay sang model dự phòng...`);
        await new Promise((resolve) => setTimeout(resolve, 500));
        continue;
      }
      throw err;
    }
  }

  throw lastError;
}