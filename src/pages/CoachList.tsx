import React, { useEffect, useState } from "react";
import { motion, AnimatePresence } from "motion/react";
import { Star, MapPin, Calendar, X, CheckCircle2, ChevronRight } from "lucide-react";
import Layout from "../components/Layout";
import { format } from "date-fns";
import { zhCN } from "date-fns/locale";

interface Coach {
  id: number;
  name: string;
  specialty: string;
  bio: string;
  rating: number;
  price: number;
  avatar: string;
  location: string;
}

interface Slot {
  id: number;
  coach_id: number;
  start_time: string;
  end_time: string;
}

export default function CoachList() {
  const [coaches, setCoaches] = useState<Coach[]>([]);
  const [selectedCoach, setSelectedCoach] = useState<Coach | null>(null);
  const [slots, setSlots] = useState<Slot[]>([]);
  const [selectedSlot, setSelectedSlot] = useState<Slot | null>(null);
  const [bookingStatus, setBookingStatus] = useState<'idle' | 'loading' | 'success' | 'error'>('idle');

  useEffect(() => {
    fetch("/api/coaches")
      .then((res) => res.json())
      .then(setCoaches);
  }, []);

  const handleSelectCoach = async (coach: Coach) => {
    setSelectedCoach(coach);
    setSelectedSlot(null);
    setBookingStatus('idle');
    const res = await fetch(`/api/coaches/${coach.id}/slots`);
    const data = await res.json();
    setSlots(data);
  };

  const handleBook = async () => {
    if (!selectedSlot) return;
    setBookingStatus('loading');
    try {
      const res = await fetch("/api/bookings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          slot_id: selectedSlot.id,
          user_name: "测试用户", // In a real app, this would be the logged-in user
        }),
      });
      if (res.ok) {
        setBookingStatus('success');
        // Refresh slots
        handleSelectCoach(selectedCoach!);
      } else {
        setBookingStatus('error');
      }
    } catch (err) {
      setBookingStatus('error');
    }
  };

  return (
    <Layout title="预约教练" showBack>
      <div className="px-4 py-6 space-y-6">
        {/* Coach List */}
        <div className="space-y-5">
          {coaches.map((coach) => (
            <motion.div
              key={coach.id}
              layoutId={`coach-${coach.id}`}
              whileHover={{ y: -4 }}
              onClick={() => handleSelectCoach(coach)}
              className="bg-white p-5 rounded-[32px] border border-slate-100 shadow-sm flex gap-5 cursor-pointer hover:shadow-xl transition-all duration-300 group"
            >
              <div className="relative">
                <img src={coach.avatar} alt={coach.name} className="w-24 h-24 rounded-[24px] object-cover shadow-md" referrerPolicy="no-referrer" />
                <div className="absolute -bottom-2 -right-2 bg-white p-1.5 rounded-xl shadow-sm border border-slate-50">
                  <div className="flex items-center gap-1 text-amber-500 text-[10px] font-black">
                    <Star className="w-3 h-3 fill-current" />
                    {coach.rating.toFixed(1)}
                  </div>
                </div>
              </div>
              <div className="flex-1 space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="font-extrabold text-slate-800 text-lg">{coach.name}</h3>
                </div>
                <p className="text-xs text-emerald-600 font-bold uppercase tracking-wider">{coach.specialty}</p>
                <div className="flex items-center gap-1.5 text-[10px] text-slate-400 font-medium">
                  <MapPin className="w-3.5 h-3.5" />
                  {coach.location}
                </div>
                <div className="flex items-center justify-between pt-1">
                  <p className="text-lg font-black text-slate-900">¥{coach.price}<span className="text-[10px] font-bold text-slate-300 ml-1">/HR</span></p>
                  <div className="w-8 h-8 rounded-full bg-slate-50 flex items-center justify-center text-slate-300 group-hover:bg-emerald-500 group-hover:text-white transition-all">
                    <ChevronRight className="w-4 h-4" />
                  </div>
                </div>
              </div>
            </motion.div>
          ))}
        </div>

        {/* Booking Modal */}
        <AnimatePresence>
          {selectedCoach && (
            <>
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => setSelectedCoach(null)}
                className="fixed inset-0 bg-slate-900/60 backdrop-blur-md z-30"
              />
              <motion.div
                initial={{ y: "100%" }}
                animate={{ y: 0 }}
                exit={{ y: "100%" }}
                className="fixed bottom-0 left-0 right-0 max-w-md mx-auto bg-white rounded-t-[48px] p-10 z-40 shadow-2xl border-t border-white/20"
              >
                <div className="w-12 h-1.5 bg-slate-100 rounded-full mx-auto mb-8" />
                
                <button 
                  onClick={() => setSelectedCoach(null)}
                  className="absolute top-8 right-8 p-3 bg-slate-50 rounded-2xl hover:bg-slate-100 transition-colors"
                >
                  <X className="w-4 h-4 text-slate-400" />
                </button>

                <div className="space-y-8">
                  <div className="flex items-center gap-5">
                    <img src={selectedCoach.avatar} alt={selectedCoach.name} className="w-20 h-20 rounded-[24px] object-cover shadow-lg" referrerPolicy="no-referrer" />
                    <div className="space-y-1">
                      <h3 className="text-2xl font-black text-slate-900">{selectedCoach.name}</h3>
                      <p className="text-sm font-bold text-emerald-600 uppercase tracking-widest">{selectedCoach.specialty}</p>
                    </div>
                  </div>

                  <div className="space-y-4">
                    <h4 className="font-black text-slate-800 flex items-center gap-2">
                      <div className="w-8 h-8 rounded-xl bg-emerald-50 flex items-center justify-center">
                        <Calendar className="w-4 h-4 text-emerald-600" />
                      </div>
                      选择预约时段
                    </h4>
                    <div className="grid grid-cols-2 gap-3">
                      {slots.length > 0 ? (
                        slots.map((slot) => (
                          <button
                            key={slot.id}
                            onClick={() => setSelectedSlot(slot)}
                            className={`p-4 rounded-[24px] text-xs font-bold border transition-all duration-300 ${
                              selectedSlot?.id === slot.id
                                ? "bg-emerald-600 border-emerald-600 text-white shadow-xl shadow-emerald-200 scale-[1.02]"
                                : "bg-slate-50 border-slate-50 text-slate-500 hover:border-slate-200"
                            }`}
                          >
                            {format(new Date(slot.start_time), "MM-dd HH:mm", { locale: zhCN })}
                          </button>
                        ))
                      ) : (
                        <div className="col-span-2 py-10 text-center space-y-2">
                          <p className="text-slate-300 font-bold">暂无可用时段</p>
                          <p className="text-[10px] text-slate-400">请尝试选择其他教练</p>
                        </div>
                      )}
                    </div>
                  </div>

                  {bookingStatus === 'success' ? (
                    <motion.div 
                      initial={{ scale: 0.9, opacity: 0 }}
                      animate={{ scale: 1, opacity: 1 }}
                      className="flex flex-col items-center gap-4 py-6 text-emerald-600"
                    >
                      <div className="w-20 h-20 rounded-full bg-emerald-50 flex items-center justify-center">
                        <CheckCircle2 className="w-10 h-10" />
                      </div>
                      <div className="text-center space-y-1">
                        <p className="text-xl font-black">预约成功</p>
                        <p className="text-xs text-slate-400 font-medium">请准时参加您的训练课程</p>
                      </div>
                      <button 
                        onClick={() => setSelectedCoach(null)}
                        className="mt-4 px-8 py-3 bg-slate-900 text-white rounded-2xl text-sm font-bold shadow-lg active:scale-95 transition-all"
                      >
                        完成
                      </button>
                    </motion.div>
                  ) : (
                    <button
                      disabled={!selectedSlot || bookingStatus === 'loading'}
                      onClick={handleBook}
                      className="w-full py-5 bg-gradient-to-r from-emerald-500 to-teal-600 text-white rounded-[24px] font-black shadow-xl shadow-emerald-200 disabled:opacity-50 disabled:shadow-none transition-all active:scale-95"
                    >
                      {bookingStatus === 'loading' ? "正在处理..." : "确认预约"}
                    </button>
                  )}
                </div>
              </motion.div>
            </>
          )}
        </AnimatePresence>
      </div>
    </Layout>
  );
}
