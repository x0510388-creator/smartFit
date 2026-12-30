import React, { useEffect, useState } from "react";
import { motion, AnimatePresence } from "motion/react";
import { Shield, ShoppingBag, X, CheckCircle2, Info } from "lucide-react";
import Layout from "../components/Layout";

interface Product {
  id: number;
  name: string;
  category: string;
  price: number;
  image: string;
  description: string;
}

export default function Recovery() {
  const [products, setProducts] = useState<Product[]>([]);
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [orderStatus, setOrderStatus] = useState<'idle' | 'success'>('idle');

  useEffect(() => {
    fetch("/api/products")
      .then((res) => res.json())
      .then((data) => {
        // Only show protective gear in recovery section
        setProducts(data.filter((p: Product) => p.category === "防护用品"));
      });
  }, []);

  const handleBuy = () => {
    setOrderStatus('success');
  };

  return (
    <Layout title="损伤康复">
      <div className="px-6 py-8 space-y-10">
        {/* Header Section */}
        <div className="space-y-2">
          <div className="inline-flex items-center gap-2 px-3 py-1 bg-blue-50 text-blue-600 rounded-full text-[10px] font-black uppercase tracking-widest border border-blue-100">
            <Shield className="w-3 h-3" />
            专业康复防护
          </div>
          <h2 className="text-3xl font-extrabold tracking-tight text-slate-900">
            运动损伤 <span className="text-blue-600">康复中心</span>
          </h2>
          <p className="text-slate-400 text-sm font-medium">科学防护，助力重返巅峰状态</p>
        </div>

        {/* Categories / Info Cards */}
        <div className="grid grid-cols-2 gap-4">
          <div className="bg-white p-5 rounded-[32px] border border-slate-100 shadow-sm space-y-3">
            <div className="w-10 h-10 rounded-2xl bg-orange-50 flex items-center justify-center text-orange-600">
              <Info className="w-5 h-5" />
            </div>
            <h3 className="font-bold text-sm text-slate-800">康复建议</h3>
            <p className="text-[10px] text-slate-400 leading-relaxed">遵循 RICE 原则：休息、冰敷、加压、抬高。</p>
          </div>
          <div className="bg-white p-5 rounded-[32px] border border-slate-100 shadow-sm space-y-3">
            <div className="w-10 h-10 rounded-2xl bg-blue-50 flex items-center justify-center text-blue-600">
              <Shield className="w-5 h-5" />
            </div>
            <h3 className="font-bold text-sm text-slate-800">专业防护</h3>
            <p className="text-[10px] text-slate-400 leading-relaxed">选择合适的护具，减少二次损伤风险。</p>
          </div>
        </div>

        {/* Product List */}
        <div className="space-y-6">
          <div className="flex items-center justify-between px-2">
            <h3 className="text-xl font-extrabold text-slate-800">康复器材 & 护具</h3>
            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">{products.length} Items</span>
          </div>
          
          <div className="grid grid-cols-1 gap-5">
            {products.map((product) => (
              <motion.div
                key={product.id}
                whileHover={{ y: -4 }}
                onClick={() => {
                  setSelectedProduct(product);
                  setOrderStatus('idle');
                }}
                className="bg-white p-4 rounded-[32px] border border-slate-100 shadow-sm flex gap-5 cursor-pointer hover:shadow-xl transition-all duration-300 group"
              >
                <div className="relative w-28 h-28 shrink-0">
                  <img src={product.image} alt={product.name} className="w-full h-full rounded-[24px] object-cover shadow-md" referrerPolicy="no-referrer" />
                  <div className="absolute top-2 left-2 bg-white/90 backdrop-blur-md px-2 py-1 rounded-lg text-[8px] font-black text-blue-600 uppercase tracking-tighter border border-blue-50">
                    {product.category}
                  </div>
                </div>
                <div className="flex-1 flex flex-col justify-between py-1">
                  <div className="space-y-1">
                    <h4 className="font-extrabold text-slate-800 text-base leading-tight group-hover:text-blue-600 transition-colors">{product.name}</h4>
                    <p className="text-[10px] text-slate-400 font-medium line-clamp-2">{product.description}</p>
                  </div>
                  <div className="flex items-center justify-between">
                    <p className="text-lg font-black text-slate-900">¥{product.price.toFixed(2)}</p>
                    <div className="w-8 h-8 rounded-full bg-blue-50 flex items-center justify-center text-blue-600 group-hover:bg-blue-600 group-hover:text-white transition-all">
                      <ShoppingBag className="w-4 h-4" />
                    </div>
                  </div>
                </div>
              </motion.div>
            ))}
          </div>
        </div>

        {/* Product Detail Modal */}
        <AnimatePresence>
          {selectedProduct && (
            <>
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => setSelectedProduct(null)}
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
                  onClick={() => setSelectedProduct(null)}
                  className="absolute top-8 right-8 p-3 bg-slate-50 rounded-2xl hover:bg-slate-100 transition-colors"
                >
                  <X className="w-4 h-4 text-slate-400" />
                </button>

                <div className="space-y-8">
                  <div className="space-y-4">
                    <img src={selectedProduct.image} alt={selectedProduct.name} className="w-full h-56 rounded-[32px] object-cover shadow-xl" referrerPolicy="no-referrer" />
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <h3 className="text-2xl font-black text-slate-900">{selectedProduct.name}</h3>
                        <p className="text-2xl font-black text-blue-600">¥{selectedProduct.price.toFixed(2)}</p>
                      </div>
                      <p className="text-sm font-bold text-slate-400">{selectedProduct.description}</p>
                    </div>
                  </div>

                  {orderStatus === 'success' ? (
                    <motion.div 
                      initial={{ scale: 0.9, opacity: 0 }}
                      animate={{ scale: 1, opacity: 1 }}
                      className="flex flex-col items-center gap-4 py-6 text-emerald-600"
                    >
                      <div className="w-20 h-20 rounded-full bg-emerald-50 flex items-center justify-center">
                        <CheckCircle2 className="w-10 h-10" />
                      </div>
                      <div className="text-center space-y-1">
                        <p className="text-xl font-black">购买成功</p>
                        <p className="text-xs text-slate-400 font-medium">我们将尽快为您安排发货</p>
                      </div>
                      <button 
                        onClick={() => setSelectedProduct(null)}
                        className="mt-4 px-8 py-3 bg-slate-900 text-white rounded-2xl text-sm font-bold shadow-lg active:scale-95 transition-all"
                      >
                        完成
                      </button>
                    </motion.div>
                  ) : (
                    <button
                      onClick={handleBuy}
                      className="w-full py-5 bg-gradient-to-r from-blue-500 to-indigo-600 text-white rounded-[24px] font-black shadow-xl shadow-blue-200 transition-all active:scale-95"
                    >
                      立即购买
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
