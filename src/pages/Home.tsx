import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { motion, AnimatePresence } from "motion/react";
import { Calendar, Trophy, Activity, ArrowRight, Play, Star, MapPin, X, CheckCircle2, ChevronRight, ShoppingBag } from "lucide-react";
import Layout from "../components/Layout";
import { format } from "date-fns";
import { zhCN } from "date-fns/locale";
import { cn } from "@/src/lib/utils";

interface Coach {
  id: number;
  name: string;
  category: string;
  specialty: string;
  bio: string;
  rating: number;
  price: number;
  avatar: string;
  location: string;
  note?: string;
  recent_review?: string;
}

interface Slot {
  id: number;
  coach_id: number;
  start_time: string;
  end_time: string;
}

export default function Home() {
  const [coaches, setCoaches] = useState<Coach[]>([]);
  const [filteredCoaches, setFilteredCoaches] = useState<Coach[]>([]);
  const [activeCategory, setActiveCategory] = useState("全部");
  const [selectedCoach, setSelectedCoach] = useState<Coach | null>(null);
  const [slots, setSlots] = useState<Slot[]>([]);
  const [selectedSlot, setSelectedSlot] = useState<Slot | null>(null);
  const [bookingStatus, setBookingStatus] = useState<'idle' | 'loading' | 'success' | 'error'>('idle');

  const categories = ["全部", "球类", "体适能", "体育中考", "体育高考", "瑜伽", "其他"];

  useEffect(() => {
    fetch("/api/coaches")
      .then((res) => res.json())
      .then((data) => {
        setCoaches(data);
        setFilteredCoaches(data);
      });
  }, []);

  useEffect(() => {
    if (activeCategory === "全部") {
      setFilteredCoaches(coaches);
    } else {
      setFilteredCoaches(coaches.filter(c => c.category === activeCategory));
    }
  }, [activeCategory, coaches]);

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
          user_name: "测试用户",
        }),
      });
      if (res.ok) {
        setBookingStatus('success');
        handleSelectCoach(selectedCoach!);
      } else {
        setBookingStatus('error');
      }
    } catch (err) {
      setBookingStatus('error');
    }
  };

  return (
    <Layout>
      <div className="px-6 py-8 space-y-10">
        {/* Welcome Section */}
        <div className="space-y-1">
          <h2 className="text-3xl font-extrabold tracking-tight text-slate-900">
            你好, <span className="gradient-text">运动者</span>
          </h2>
          <p className="text-slate-400 text-sm font-medium">今天准备挑战什么？</p>
        </div>

        {/* Hero Banner - Bento Style */}
        <motion.div 
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          className="relative h-56 rounded-[40px] overflow-hidden bg-slate-900 text-white p-8 flex flex-col justify-end group cursor-pointer premium-shadow"
        >
          <img 
            src="https://images.unsplash.com/photo-1534438327276-14e5300c3a48?auto=format&fit=crop&q=80&w=800" 
            alt="Hero" 
            className="absolute inset-0 w-full h-full object-cover opacity-60 group-hover:scale-110 transition-transform duration-1000"
            referrerPolicy="no-referrer"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-slate-900 via-transparent to-transparent opacity-80" />
          <div className="relative z-10 space-y-2">
            <div className="inline-flex items-center gap-2 px-3 py-1 bg-emerald-500/20 backdrop-blur-md rounded-full border border-emerald-500/30">
              <div className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
              <span className="text-[10px] font-bold uppercase tracking-widest text-emerald-300">New Program</span>
            </div>
            <h2 className="text-2xl font-extrabold leading-tight">21天<br/>体能重塑计划</h2>
            <p className="text-slate-300 text-xs font-medium opacity-80">由 AI 实时监控您的每一个动作</p>
          </div>
          <div className="absolute top-8 right-8 bg-white/10 backdrop-blur-xl p-3 rounded-2xl border border-white/20 group-hover:bg-emerald-500 transition-colors duration-500">
            <Play className="w-6 h-6 fill-white" />
          </div>
        </motion.div>

        {/* Quick Actions - Bento Grid */}
        <div className="grid grid-cols-2 gap-5">
          <Link to="/ai" className="bg-white p-6 rounded-[32px] border border-slate-100 shadow-sm hover:shadow-xl hover:-translate-y-1 transition-all duration-300 flex flex-col gap-4 group">
            <div className="w-12 h-12 rounded-2xl bg-purple-50 flex items-center justify-center text-purple-600 group-hover:bg-purple-600 group-hover:text-white transition-colors duration-300">
              <Activity className="w-6 h-6" />
            </div>
            <div>
              <h3 className="font-extrabold text-slate-800">AI 助手</h3>
              <p className="text-[10px] text-slate-400 font-medium mt-1">姿态识别 语音纠错</p>
            </div>
          </Link>
          <Link to="/mall" className="bg-white p-6 rounded-[32px] border border-slate-100 shadow-sm hover:shadow-xl hover:-translate-y-1 transition-all duration-300 flex flex-col gap-4 group">
            <div className="w-12 h-12 rounded-2xl bg-blue-50 flex items-center justify-center text-blue-600 group-hover:bg-blue-600 group-hover:text-white transition-colors duration-300">
              <ShoppingBag className="w-6 h-6" />
            </div>
            <div>
              <h3 className="font-extrabold text-slate-800">智体商城</h3>
              <p className="text-[10px] text-slate-400 font-medium mt-1">专业器材 运动营养</p>
            </div>
          </Link>
        </div>

        {/* Coach Section - Integrated from CoachList */}
        <div className="space-y-6">
          <div className="flex items-center justify-between px-2">
            <h3 className="text-xl font-extrabold text-slate-800">找私教</h3>
            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">{filteredCoaches.length} Coaches</span>
          </div>

          {/* Category Filter */}
          <div className="flex items-center gap-2 overflow-x-auto pb-2 no-scrollbar">
            {categories.map((cat) => (
              <button
                key={cat}
                onClick={() => setActiveCategory(cat)}
                className={cn(
                  "px-4 py-2 rounded-full text-xs font-bold whitespace-nowrap transition-all",
                  activeCategory === cat 
                    ? "bg-emerald-600 text-white shadow-lg shadow-emerald-100" 
                    : "bg-white text-slate-400 border border-slate-100 hover:border-emerald-200"
                )}
              >
                {cat}
              </button>
            ))}
          </div>

          <div className="space-y-5">
            {filteredCoaches.map((coach) => (
              <motion.div
                key={coach.id}
                whileHover={{ y: -4 }}
                onClick={() => handleSelectCoach(coach)}
                className="bg-white p-5 rounded-[32px] border border-slate-100 shadow-sm flex flex-col gap-4 cursor-pointer hover:shadow-xl transition-all duration-300 group"
              >
                <div className="flex gap-5">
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
                      {coach.note && (
                        <span className="text-[10px] font-bold text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded-lg">
                          {coach.note}
                        </span>
                      )}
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
                </div>
                
                {/* Review Snippet */}
                {coach.recent_review && (
                  <div className="bg-slate-50/50 p-3 rounded-2xl border border-slate-100/50">
                    <p className="text-[10px] text-slate-500 italic font-medium leading-relaxed">
                      {coach.recent_review}
                    </p>
                  </div>
                )}
              </motion.div>
            ))}
          </div>
        </div>

        {/* Stats Section - Modern Glass Style */}
        <div className="bg-gradient-to-br from-emerald-500 to-teal-600 rounded-[40px] p-8 text-white shadow-xl shadow-emerald-200 relative overflow-hidden">
          <div className="absolute top-0 right-0 w-32 h-32 bg-white/10 rounded-full blur-2xl -mr-16 -mt-16" />
          <div className="relative z-10 space-y-6">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-lg">今日成就</h3>
              <div className="bg-white/20 backdrop-blur-md p-2 rounded-xl">
                <Trophy className="w-5 h-5 text-amber-300" />
              </div>
            </div>
            <div className="grid grid-cols-3 gap-6">
              <div className="space-y-1">
                <p className="text-3xl font-extrabold">45</p>
                <p className="text-[10px] font-bold uppercase tracking-widest opacity-70">Mins</p>
              </div>
              <div className="space-y-1">
                <p className="text-3xl font-extrabold">320</p>
                <p className="text-[10px] font-bold uppercase tracking-widest opacity-70">Kcal</p>
              </div>
              <div className="space-y-1">
                <p className="text-3xl font-extrabold">85</p>
                <p className="text-[10px] font-bold uppercase tracking-widest opacity-70">Score</p>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Booking Modal - Copied from CoachList */}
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
    </Layout>
  );
}
