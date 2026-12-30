import React, { useRef, useEffect, useState } from "react";
import { motion } from "motion/react";
import { Camera, Zap, AlertCircle, CheckCircle2, RefreshCw } from "lucide-react";
import Layout from "../components/Layout";
import { Pose, Results } from "@mediapipe/pose";
import * as drawingUtils from "@mediapipe/drawing_utils";
import { GoogleGenAI } from "@google/genai";

export default function AIAssistant() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [isCameraActive, setIsCameraActive] = useState(false);
  const [feedback, setFeedback] = useState("准备好开始了吗？");
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [aiAnalysis, setAiAnalysis] = useState<string | null>(null);

  useEffect(() => {
    let pose: Pose | null = null;
    let cameraStream: MediaStream | null = null;

    if (isCameraActive) {
      pose = new Pose({
        locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/pose/${file}`,
      });

      pose.setOptions({
        modelComplexity: 1,
        smoothLandmarks: true,
        minDetectionConfidence: 0.5,
        minTrackingConfidence: 0.5,
      });

      pose.onResults((results: Results) => {
        if (!canvasRef.current || !videoRef.current) return;
        const canvasCtx = canvasRef.current.getContext("2d")!;
        
        canvasCtx.save();
        canvasCtx.clearRect(0, 0, canvasRef.current.width, canvasRef.current.height);
        
        // Draw landmarks
        if (results.poseLandmarks) {
          drawingUtils.drawConnectors(canvasCtx, results.poseLandmarks, (Pose as any).POSE_CONNECTIONS, {
            color: "#10b981",
            lineWidth: 4,
          });
          drawingUtils.drawLandmarks(canvasCtx, results.poseLandmarks, {
            color: "#ffffff",
            lineWidth: 2,
            radius: 4,
          });

          // Simple heuristic feedback
          const leftShoulder = results.poseLandmarks[11];
          const rightShoulder = results.poseLandmarks[12];
          if (Math.abs(leftShoulder.y - rightShoulder.y) > 0.05) {
            setFeedback("请保持双肩水平");
          } else {
            setFeedback("姿势标准，继续保持");
          }
        }
        canvasCtx.restore();
      });

      const startCamera = async () => {
        try {
          cameraStream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480 } });
          if (videoRef.current) {
            videoRef.current.srcObject = cameraStream;
            videoRef.current.onloadedmetadata = () => {
              videoRef.current?.play();
              const processVideo = async () => {
                if (videoRef.current && pose) {
                  await pose.send({ image: videoRef.current });
                  requestAnimationFrame(processVideo);
                }
              };
              processVideo();
            };
          }
        } catch (err) {
          console.error("Camera error:", err);
          setFeedback("无法访问摄像头");
        }
      };

      startCamera();
    }

    return () => {
      cameraStream?.getTracks().forEach(track => track.stop());
      pose?.close();
    };
  }, [isCameraActive]);

  const handleAnalyzeWithAI = async () => {
    if (!canvasRef.current) return;
    setIsAnalyzing(true);
    setAiAnalysis(null);

    try {
      const imageData = canvasRef.current.toDataURL("image/jpeg").split(",")[1];
      const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
      
      const response = await ai.models.generateContent({
        model: "gemini-3-flash-preview",
        contents: [
          {
            parts: [
              { text: "你是一个专业的AI健身教练。请根据这张运动姿态识别图，给出专业的纠错建议和鼓励。字数在100字以内。" },
              { inlineData: { mimeType: "image/jpeg", data: imageData } }
            ]
          }
        ]
      });

      setAiAnalysis(response.text || "AI 暂时无法分析，请稍后再试。");
    } catch (err) {
      console.error("AI analysis error:", err);
      setAiAnalysis("分析出错，请检查网络或 API 配置。");
    } finally {
      setIsAnalyzing(false);
    }
  };

  return (
    <Layout title="AI 运动助手" showBack>
      <div className="px-4 py-6 space-y-6">
        {/* Viewport */}
        <div className="relative aspect-[3/4] bg-stone-900 rounded-[40px] overflow-hidden shadow-2xl border-4 border-white">
          {!isCameraActive ? (
            <div className="absolute inset-0 flex flex-col items-center justify-center text-stone-500 space-y-4">
              <div className="w-20 h-20 rounded-full bg-stone-800 flex items-center justify-center">
                <Camera className="w-8 h-8" />
              </div>
              <p className="text-sm font-medium">点击下方按钮开启摄像头</p>
            </div>
          ) : (
            <>
              <video ref={videoRef} className="absolute inset-0 w-full h-full object-cover opacity-50" playsInline muted />
              <canvas ref={canvasRef} width={640} height={853} className="absolute inset-0 w-full h-full object-cover" />
              
              {/* HUD */}
              <div className="absolute top-6 left-6 right-6 flex justify-between items-start">
                <div className="bg-black/40 backdrop-blur-md px-4 py-2 rounded-2xl border border-white/20 flex items-center gap-2">
                  <div className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                  <span className="text-white text-xs font-bold uppercase tracking-widest">Live AI</span>
                </div>
              </div>

              <div className="absolute bottom-6 left-6 right-6">
                <div className="bg-white/90 backdrop-blur-md p-4 rounded-3xl shadow-xl border border-white flex items-center gap-3">
                  <div className={`w-10 h-10 rounded-2xl flex items-center justify-center ${feedback.includes('标准') ? 'bg-emerald-100 text-emerald-600' : 'bg-amber-100 text-amber-600'}`}>
                    {feedback.includes('标准') ? <CheckCircle2 className="w-6 h-6" /> : <AlertCircle className="w-6 h-6" />}
                  </div>
                  <p className="text-sm font-bold text-stone-800">{feedback}</p>
                </div>
              </div>
            </>
          )}
        </div>

        {/* Controls */}
        <div className="space-y-4">
          {!isCameraActive ? (
            <button
              onClick={() => setIsCameraActive(true)}
              className="w-full py-5 bg-emerald-600 text-white rounded-3xl font-bold shadow-lg shadow-emerald-200 flex items-center justify-center gap-2 active:scale-95 transition-all"
            >
              <Camera className="w-5 h-5" />
              开启 AI 实时指导
            </button>
          ) : (
            <div className="grid grid-cols-2 gap-4">
              <button
                onClick={() => setIsCameraActive(false)}
                className="py-4 bg-stone-100 text-stone-600 rounded-3xl font-bold active:scale-95 transition-all"
              >
                停止练习
              </button>
              <button
                disabled={isAnalyzing}
                onClick={handleAnalyzeWithAI}
                className="py-4 bg-purple-600 text-white rounded-3xl font-bold shadow-lg shadow-purple-200 flex items-center justify-center gap-2 active:scale-95 transition-all disabled:opacity-50"
              >
                {isAnalyzing ? <RefreshCw className="w-5 h-5 animate-spin" /> : <Zap className="w-5 h-5" />}
                AI 深度分析
              </button>
            </div>
          )}
        </div>

        {/* AI Analysis Result */}
        {aiAnalysis && (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            className="bg-purple-50 p-6 rounded-[32px] border border-purple-100 space-y-3"
          >
            <div className="flex items-center gap-2 text-purple-600">
              <Zap className="w-5 h-5 fill-current" />
              <h3 className="font-bold">AI 教练建议</h3>
            </div>
            <p className="text-sm text-stone-700 leading-relaxed italic">
              "{aiAnalysis}"
            </p>
          </motion.div>
        )}
      </div>
    </Layout>
  );
}
