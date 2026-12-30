import React from "react";
import { Link, useLocation } from "react-router-dom";
import { Home, Zap, Shield, ShoppingBag, User, ChevronLeft } from "lucide-react";
import { cn } from "@/src/lib/utils";

interface LayoutProps {
  children: React.ReactNode;
  title?: string;
  showBack?: boolean;
}

export default function Layout({ children, title, showBack }: LayoutProps) {
  const location = useLocation();

  const navItems = [
    { icon: Home, label: "首页", path: "/" },
    { icon: Zap, label: "AI训练", path: "/ai" },
    { icon: Shield, label: "损伤康复", path: "/recovery" },
    { icon: ShoppingBag, label: "商城", path: "/mall" },
    { icon: User, label: "我的", path: "/profile" },
  ];

  return (
    <div className="flex flex-col h-screen bg-slate-50 text-slate-900 font-sans max-w-md mx-auto border-x border-slate-200 shadow-2xl overflow-hidden relative">
      {/* Decorative Background Elements */}
      <div className="absolute top-[-10%] left-[-10%] w-64 h-64 bg-emerald-200/20 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute bottom-[10%] right-[-10%] w-64 h-64 bg-blue-200/20 rounded-full blur-3xl pointer-events-none" />

      {/* Header */}
      <header className="flex items-center justify-between px-6 py-4 glass sticky top-0 z-20 border-b border-white/20">
        <div className="flex items-center gap-3">
          {showBack && (
            <Link to={-1 as any} className="p-2 -ml-2 hover:bg-white/50 rounded-2xl transition-all active:scale-90">
              <ChevronLeft className="w-5 h-5 text-slate-600" />
            </Link>
          )}
          <h1 className="text-xl font-extrabold tracking-tight text-slate-800">{title || "智体私教"}</h1>
        </div>
        <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-emerald-400 to-emerald-600 flex items-center justify-center text-white text-xs font-bold shadow-lg shadow-emerald-200 ring-2 ring-white">
          ZT
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 overflow-y-auto pb-24 relative z-10 scroll-smooth">
        {children}
      </main>

      {/* Bottom Navigation */}
      <nav className="flex items-center justify-around glass border-t border-white/20 py-3 px-6 absolute bottom-6 left-6 right-6 rounded-[32px] z-20 premium-shadow">
        {navItems.map((item) => {
          const isActive = location.pathname === item.path;
          return (
            <Link
              key={item.path}
              to={item.path}
              className={cn(
                "flex flex-col items-center gap-1.5 transition-all duration-300",
                isActive ? "text-emerald-600 scale-110" : "text-slate-400 hover:text-slate-600"
              )}
            >
              <div className={cn(
                "p-2 rounded-xl transition-all duration-300",
                isActive ? "bg-emerald-50 shadow-inner" : "bg-transparent"
              )}>
                <item.icon className={cn("w-5 h-5", isActive && "fill-emerald-600/10")} />
              </div>
              <span className={cn("text-[10px] font-bold tracking-wide", isActive ? "opacity-100" : "opacity-60")}>
                {item.label}
              </span>
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
