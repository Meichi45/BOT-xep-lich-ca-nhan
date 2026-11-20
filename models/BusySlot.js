import mongoose from 'mongoose';

const busySlotSchema = new mongoose.Schema({
  title: { type: String, required: true },
  startTime: { type: Date, required: true },
  endTime: { type: Date, required: true },
  isReminded60m: { type: Boolean, default: false },
  isReminded30m: { type: Boolean, default: false },
});

export default mongoose.model('BusySlot', busySlotSchema);