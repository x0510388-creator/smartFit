import React, { useEffect, useState } from "react";
import { motion } from "motion/react";
import { Settings, ChevronRight, Calendar, CreditCard, Shield, HelpCircle, LogOut, Star } from "lucide-react";
import Layout from "../components/Layout";
import { format } from "date-fns";
import { zhCN } from "date-fns/locale";

interface Booking {
  id: number;
  coach_name: string;
  specialty: string;
  start_time: string;
  end_time: string;
  status: string;
}

export default function Profile() {
  const [bookings, setBookings] = useState<Booking[]>([]);

  useEffect(() => {
    fetch("/api/my-bookings")
      .then((res) => res.json())
      .then(setBookings);
  }, []);

  const menuItems = [
    { icon: CreditCard, label: "我的钱包", extra: "余额 ¥0.00" },
    { icon: Shield, label: "隐私与安全" },
    { icon: HelpCircle, label: "帮助与反馈" },
  ];

  return (
    <Layout title="个人中心">
      <div className="px-6 py-10 space-y-10">
        {/* User Header */}
        <div className="flex items-center gap-5">
          <div className="w-24 h-24 rounded-[40px] bg-gradient-to-br from-emerald-400 to-emerald-600 flex items-center justify-center text-white text-3xl font-black border-4 border-white shadow-xl">
            ZT
          </div>
          <div className="flex-1 space-y-1">
            <h2 className="text-2xl font-black text-slate-900">测试用户</h2>
            <p className="text-xs text-slate-400 font-bold tracking-widest">UID: 1029384756</p>
            <div className="mt-2 inline-flex items-center gap-2 px-3 py-1 bg-emerald-50 text-emerald-600 rounded-xl text-[10px] font-black uppercase tracking-widest border border-emerald-100">
              <Star className="w-3 h-3 fill-current" />
              Silver Member
            </div>
          </div>
          <button className="p-3 bg-white rounded-2xl border border-slate-100 shadow-sm hover:shadow-md transition-all active:scale-90">
            <Settings className="w-5 h-5 text-slate-400" />
          </button>
        </div>

        {/* My Bookings */}
        <div className="space-y-5">
          <div className="flex items-center justify-between px-2">
            <h3 className="text-lg font-black text-slate-800">我的预约</h3>
            <span className="px-3 py-1 bg-slate-100 text-slate-400 rounded-full text-[10px] font-bold uppercase tracking-widest">
              {bookings.length} Sessions
            </span>
          </div>
          
          <div className="space-y-4">
            {bookings.length > 0 ? (
              bookings.map((booking) => (
                <motion.div 
                  key={booking.id} 
                  whileHover={{ x: 5 }}
                  className="bg-white p-5 rounded-[32px] border border-slate-100 shadow-sm flex items-center gap-5 group cursor-pointer"
                >
                  <div className="w-14 h-14 rounded-2xl bg-emerald-50 flex items-center justify-center text-emerald-600 group-hover:bg-emerald-600 group-hover:text-white transition-all duration-300">
                    <Calendar className="w-7 h-7" />
                  </div>
                  <div className="flex-1 space-y-1">
                    <h4 className="font-extrabold text-slate-800">{booking.coach_name}</h4>
                    <p className="text-[10px] text-slate-400 font-bold uppercase tracking-widest">
                      {format(new Date(booking.start_time), "yyyy-MM-dd HH:mm", { locale: zhCN })}
                    </p>
                  </div>
                  <div className="text-right">
                    <span className="text-[10px] font-black text-emerald-600 bg-emerald-50 px-3 py-1.5 rounded-xl border border-emerald-100">
                      已确认
                    </span>
                  </div>
                </motion.div>
              ))
            ) : (
              <div className="bg-slate-50 border-2 border-dashed border-slate-200 rounded-[40px] p-12 text-center space-y-2">
                <p className="text-slate-300 font-bold">暂无预约记录</p>
                <p className="text-[10px] text-slate-400 font-medium">快去预约您的第一位私人教练吧</p>
              </div>
            )}
          </div>
        </div>

        {/* Menu List */}
        <div className="bg-white rounded-[40px] border border-slate-100 shadow-sm overflow-hidden">
          {menuItems.map((item, i) => (
            <button
              key={i}
              className={`w-full flex items-center gap-5 p-6 hover:bg-slate-50 transition-all group ${
                i !== menuItems.length - 1 ? "border-b border-slate-50" : ""
              }`}
            >
              <div className="w-10 h-10 rounded-xl bg-slate-50 flex items-center justify-center text-slate-400 group-hover:text-emerald-600 transition-colors">
                <item.icon className="w-5 h-5" />
              </div>
              <span className="flex-1 text-left text-sm font-extrabold text-slate-700">{item.label}</span>
              {item.extra && <span className="text-[10px] text-slate-400 font-bold">{item.extra}</span>}
              <ChevronRight className="w-4 h-4 text-slate-300 group-hover:translate-x-1 transition-transform" />
            </button>
          ))}
        </div>

        {/* Logout */}
        <button className="w-full py-6 text-red-500 font-black flex items-center justify-center gap-3 bg-red-50 rounded-[40px] hover:bg-red-100 active:scale-95 transition-all shadow-sm">
          <LogOut className="w-5 h-5" />
          退出登录
        </button>
      </div>
    </Layout>
  );
}
