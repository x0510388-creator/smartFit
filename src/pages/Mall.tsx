import React, { useEffect, useState } from "react";
import { motion, AnimatePresence } from "motion/react";
import { ShoppingBag, X, CheckCircle2, Search, Filter } from "lucide-react";
import Layout from "../components/Layout";
import { cn } from "@/src/lib/utils";

interface Product {
  id: number;
  name: string;
  category: string;
  price: number;
  image: string;
  description: string;
}

export default function Mall() {
  const [products, setProducts] = useState<Product[]>([]);
  const [filteredProducts, setFilteredProducts] = useState<Product[]>([]);
  const [activeCategory, setActiveCategory] = useState("全部");
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [orderStatus, setOrderStatus] = useState<'idle' | 'success'>('idle');

  const categories = ["全部", "运动器材", "防护用品", "运动营养"];

  useEffect(() => {
    fetch("/api/products")
      .then((res) => res.json())
      .then((data) => {
        setProducts(data);
        setFilteredProducts(data);
      });
  }, []);

  useEffect(() => {
    if (activeCategory === "全部") {
      setFilteredProducts(products);
    } else {
      setFilteredProducts(products.filter(p => p.category === activeCategory));
    }
  }, [activeCategory, products]);

  const handleBuy = () => {
    setOrderStatus('success');
  };

  return (
    <Layout title="智体商城">
      <div className="px-6 py-8 space-y-8">
        {/* Search Bar */}
        <div className="relative">
          <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
          <input 
            type="text" 
            placeholder="搜索运动器材、护具、营养品..." 
            className="w-full bg-white border border-slate-100 rounded-2xl py-4 pl-12 pr-4 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-emerald-500/20 transition-all shadow-sm"
          />
        </div>

        {/* Category Filter */}
        <div className="flex items-center gap-3 overflow-x-auto pb-2 no-scrollbar">
          {categories.map((cat) => (
            <button
              key={cat}
              onClick={() => setActiveCategory(cat)}
              className={cn(
                "px-5 py-2.5 rounded-full text-xs font-bold whitespace-nowrap transition-all",
                activeCategory === cat 
                  ? "bg-slate-900 text-white shadow-lg" 
                  : "bg-white text-slate-400 border border-slate-100 hover:border-slate-200"
              )}
            >
              {cat}
            </button>
          ))}
        </div>

        {/* Product Grid */}
        <div className="grid grid-cols-2 gap-4">
          {filteredProducts.map((product) => (
            <motion.div
              key={product.id}
              whileHover={{ y: -4 }}
              onClick={() => {
                setSelectedProduct(product);
                setOrderStatus('idle');
              }}
              className="bg-white rounded-[32px] border border-slate-100 shadow-sm overflow-hidden cursor-pointer hover:shadow-xl transition-all duration-300 group"
            >
              <div className="aspect-square relative overflow-hidden">
                <img src={product.image} alt={product.name} className="w-full h-full object-cover group-hover:scale-110 transition-transform duration-500" referrerPolicy="no-referrer" />
                <div className="absolute top-3 left-3 bg-white/90 backdrop-blur-md px-2 py-1 rounded-lg text-[8px] font-black text-slate-900 uppercase tracking-tighter border border-slate-50">
                  {product.category}
                </div>
              </div>
              <div className="p-4 space-y-2">
                <h4 className="font-extrabold text-slate-800 text-sm line-clamp-1 group-hover:text-emerald-600 transition-colors">{product.name}</h4>
                <div className="flex items-center justify-between">
                  <p className="text-base font-black text-slate-900">¥{product.price.toFixed(0)}</p>
                  <div className="w-8 h-8 rounded-full bg-slate-50 flex items-center justify-center text-slate-400 group-hover:bg-emerald-500 group-hover:text-white transition-all">
                    <ShoppingBag className="w-4 h-4" />
                  </div>
                </div>
              </div>
            </motion.div>
          ))}
        </div>

        {/* Empty State */}
        {filteredProducts.length === 0 && (
          <div className="py-20 text-center space-y-4">
            <div className="w-20 h-20 bg-slate-50 rounded-full flex items-center justify-center mx-auto">
              <ShoppingBag className="w-8 h-8 text-slate-200" />
            </div>
            <p className="text-slate-400 font-bold">该分类暂无商品</p>
          </div>
        )}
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
                  <img src={selectedProduct.image} alt={selectedProduct.name} className="w-full h-64 rounded-[32px] object-cover shadow-xl" referrerPolicy="no-referrer" />
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <h3 className="text-2xl font-black text-slate-900">{selectedProduct.name}</h3>
                      <p className="text-2xl font-black text-emerald-600">¥{selectedProduct.price.toFixed(0)}</p>
                    </div>
                    <div className="inline-block px-3 py-1 bg-slate-100 rounded-full text-[10px] font-bold text-slate-500 uppercase tracking-widest">
                      {selectedProduct.category}
                    </div>
                    <p className="text-sm font-bold text-slate-400 leading-relaxed">{selectedProduct.description}</p>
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
                    className="w-full py-5 bg-gradient-to-r from-emerald-500 to-teal-600 text-white rounded-[24px] font-black shadow-xl shadow-emerald-200 transition-all active:scale-95"
                  >
                    立即购买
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
