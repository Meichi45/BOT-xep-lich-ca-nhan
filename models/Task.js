import mongoose from 'mongoose';

const taskSchema = new mongoose.Schema(
  {
    title: { type: String, required: true },
    parentGoal: { type: String, default: '' },
    guidance: { type: String, default: '' },
    scheduledStart: { type: Date, required: true },
    durationMinutes: { type: Number, default: 45 },
    deadline: { type: Date },
    status: {
      type: String,
      enum: ['pending', 'completed', 'postponed'],
      default: 'pending',
    },
   isReminded60m: { type: Boolean, default: false },
   isReminded30m: { type: Boolean, default: false },
  },
  { timestamps: true }
);

export default mongoose.model('Task', taskSchema);