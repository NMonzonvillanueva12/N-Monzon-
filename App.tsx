
import React, { useState, useRef, useEffect, useCallback } from 'react';
import { GoogleGenAI, Modality, Type, LiveServerMessage } from '@google/genai';
import { Camera, Play, Square, Coins, Smile, AlertCircle, Info } from 'lucide-react';
import { COST_PER_LAUGH } from './types';
import { decode, encode, decodeAudioData, blobToBase64 } from './utils/audio-utils';

const GEMINI_MODEL = 'gemini-2.5-flash-native-audio-preview-12-2025';
const FRAME_RATE = 2; // Low frame rate is sufficient for expression detection

const App: React.FC = () => {
  const [laughCount, setLaughCount] = useState(0);
  const [isLaughing, setIsLaughing] = useState(false);
  const [isActive, setIsActive] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isModelThinking, setIsModelThinking] = useState(false);

  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sessionRef = useRef<any>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const frameIntervalRef = useRef<number | null>(null);
  const lastLaughTimeRef = useRef<number>(0);

  const totalCost = laughCount * COST_PER_LAUGH;

  const handleLaughDetected = useCallback(() => {
    const now = Date.now();
    // Throttle to prevent multiple counts for the same laugh episode (1.5s cool down)
    if (now - lastLaughTimeRef.current > 1500) {
      setLaughCount(prev => prev + 1);
      setIsLaughing(true);
      lastLaughTimeRef.current = now;
      setTimeout(() => setIsLaughing(false), 2000);
    }
    return "Laugh recorded successfully";
  }, []);

  const stopSession = useCallback(() => {
    if (frameIntervalRef.current) {
      window.clearInterval(frameIntervalRef.current);
      frameIntervalRef.current = null;
    }
    if (sessionRef.current) {
      sessionRef.current = null;
    }
    setIsActive(false);
    setIsModelThinking(false);
  }, []);

  const startSession = async () => {
    try {
      setError(null);
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: 640, height: 480 },
        audio: true
      });

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }

      const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });
      const inputAudioCtx = new AudioContext({ sampleRate: 16000 });
      const outputAudioCtx = new AudioContext({ sampleRate: 24000 });
      audioContextRef.current = outputAudioCtx;

      const sessionPromise = ai.live.connect({
        model: GEMINI_MODEL,
        config: {
          responseModalities: [Modality.AUDIO],
          systemInstruction: `You are a professional laugh detection observer. 
          Your only task is to monitor the camera and microphone stream to identify when the user is laughing.
          Whenever the user starts a distinct new laugh, call the 'incrementLaughCount' function immediately.
          Do not call it repeatedly for a continuous laugh; wait for the next distinct laugh.
          You do not need to speak back unless necessary, just focus on detecting laughs.`,
          tools: [{
            functionDeclarations: [{
              name: 'incrementLaughCount',
              parameters: {
                type: Type.OBJECT,
                properties: {},
                required: []
              },
              description: 'Call this function when the user laughs.'
            }]
          }]
        },
        callbacks: {
          onopen: () => {
            setIsActive(true);
            setIsModelThinking(true);
            
            // Start Audio Streaming
            const source = inputAudioCtx.createMediaStreamSource(stream);
            const scriptProcessor = inputAudioCtx.createScriptProcessor(4096, 1, 1);
            scriptProcessor.onaudioprocess = (e) => {
              const inputData = e.inputBuffer.getChannelData(0);
              const l = inputData.length;
              const int16 = new Int16Array(l);
              for (let i = 0; i < l; i++) {
                int16[i] = inputData[i] * 32768;
              }
              const pcmBlob = {
                data: encode(new Uint8Array(int16.buffer)),
                mimeType: 'audio/pcm;rate=16000',
              };
              sessionPromise.then(session => session.sendRealtimeInput({ media: pcmBlob }));
            };
            source.connect(scriptProcessor);
            scriptProcessor.connect(inputAudioCtx.destination);

            // Start Video Streaming
            frameIntervalRef.current = window.setInterval(() => {
              if (videoRef.current && canvasRef.current) {
                const ctx = canvasRef.current.getContext('2d');
                if (ctx) {
                  ctx.drawImage(videoRef.current, 0, 0, 320, 240);
                  canvasRef.current.toBlob(async (blob) => {
                    if (blob) {
                      const base64Data = await blobToBase64(blob);
                      sessionPromise.then(session => session.sendRealtimeInput({
                        media: { data: base64Data, mimeType: 'image/jpeg' }
                      }));
                    }
                  }, 'image/jpeg', 0.5);
                }
              }
            }, 1000 / FRAME_RATE);
          },
          onmessage: async (message: LiveServerMessage) => {
            if (message.toolCall) {
              for (const fc of message.toolCall.functionCalls) {
                if (fc.name === 'incrementLaughCount') {
                  const result = handleLaughDetected();
                  sessionPromise.then(session => session.sendToolResponse({
                    functionResponses: {
                      id: fc.id,
                      name: fc.name,
                      response: { result }
                    }
                  }));
                }
              }
            }
          },
          onerror: (e) => {
            console.error("Gemini Error:", e);
            setError("Connection error. Please try again.");
            stopSession();
          },
          onclose: () => stopSession()
        }
      });

      sessionRef.current = await sessionPromise;

    } catch (err: any) {
      setError(err.message || "Failed to start camera/session");
      setIsActive(false);
    }
  };

  return (
    <div className="flex flex-col min-h-screen bg-slate-950 text-slate-100 font-sans p-4 md:p-8">
      {/* Header */}
      <header className="max-w-6xl mx-auto w-full flex justify-between items-center mb-8 border-b border-slate-800 pb-4">
        <div className="flex items-center gap-3">
          <div className="p-2 bg-indigo-600 rounded-lg">
            <Smile className="w-8 h-8 text-white" />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight">LaughMeter Pro</h1>
            <p className="text-slate-400 text-sm">Real-time Smile Tracking & Billing</p>
          </div>
        </div>
        <div className="hidden md:flex items-center gap-2 px-4 py-2 bg-slate-900 rounded-full border border-slate-800">
          <Info className="w-4 h-4 text-indigo-400" />
          <span className="text-xs text-slate-300">Each laugh adds €{COST_PER_LAUGH.toFixed(2)} to your bill</span>
        </div>
      </header>

      <main className="max-w-6xl mx-auto w-full grid grid-cols-1 lg:grid-cols-12 gap-8">
        {/* Left Column: Camera View */}
        <div className="lg:col-span-8 flex flex-col gap-4">
          <div className="relative group rounded-2xl overflow-hidden border-2 border-slate-800 bg-black aspect-video shadow-2xl shadow-indigo-500/10">
            <video
              ref={videoRef}
              autoPlay
              muted
              playsInline
              className={`w-full h-full object-cover transform scale-x-[-1] transition-opacity duration-500 ${isActive ? 'opacity-100' : 'opacity-40'}`}
            />
            
            <canvas ref={canvasRef} width="320" height="240" className="hidden" />

            {!isActive && (
              <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-900/60 backdrop-blur-sm">
                <Camera className="w-16 h-16 text-slate-500 mb-4" />
                <p className="text-slate-300 font-medium text-lg">Camera is currently inactive</p>
                <button
                  onClick={startSession}
                  className="mt-6 flex items-center gap-2 px-8 py-3 bg-indigo-600 hover:bg-indigo-500 active:scale-95 transition-all rounded-xl font-bold shadow-lg shadow-indigo-600/20"
                >
                  <Play className="w-5 h-5 fill-current" />
                  Start Tracking
                </button>
              </div>
            )}

            {isLaughing && (
              <div className="absolute top-6 left-6 animate-bounce">
                <div className="flex items-center gap-2 bg-yellow-400 text-black px-4 py-2 rounded-full font-black text-xl shadow-xl border-2 border-white">
                  <Smile className="w-6 h-6" />
                  LAUGH DETECTED!
                </div>
              </div>
            )}

            {isActive && (
              <div className="absolute bottom-6 right-6 flex gap-3">
                <button
                  onClick={stopSession}
                  className="flex items-center gap-2 px-6 py-2 bg-red-600/90 hover:bg-red-500 transition-colors rounded-lg font-bold backdrop-blur-md"
                >
                  <Square className="w-4 h-4 fill-current" />
                  Stop session
                </button>
              </div>
            )}

            {isModelThinking && (
              <div className="absolute bottom-6 left-6 flex items-center gap-2 px-4 py-1.5 bg-slate-900/80 rounded-full border border-slate-700 backdrop-blur-md">
                <span className="relative flex h-2 w-2">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-green-400 opacity-75"></span>
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-green-500"></span>
                </span>
                <span className="text-xs font-medium text-slate-300">AI Observer Active</span>
              </div>
            )}
          </div>

          {error && (
            <div className="flex items-center gap-3 p-4 bg-red-500/10 border border-red-500/50 rounded-xl text-red-400 animate-pulse">
              <AlertCircle className="w-5 h-5 flex-shrink-0" />
              <p className="text-sm font-medium">{error}</p>
            </div>
          )}
        </div>

        {/* Right Column: Stats & Billing */}
        <div className="lg:col-span-4 flex flex-col gap-6">
          <div className="bg-slate-900/50 border border-slate-800 rounded-3xl p-8 flex flex-col items-center text-center shadow-xl">
            <h2 className="text-slate-400 font-bold uppercase tracking-widest text-xs mb-8">Laugh Count</h2>
            <div className="relative mb-2">
               <span className={`text-8xl font-black transition-all duration-300 ${isLaughing ? 'text-yellow-400 scale-110' : 'text-white'}`}>
                {laughCount}
              </span>
            </div>
            <p className="text-slate-500 text-sm mb-12">Detected since start</p>
            
            <div className="w-full border-t border-slate-800 pt-8 mt-4">
              <div className="flex justify-between items-center mb-4">
                 <span className="text-slate-400 font-medium">Rate</span>
                 <span className="text-slate-200">€{COST_PER_LAUGH.toFixed(2)} / laugh</span>
              </div>
              <div className="flex justify-between items-end">
                <div className="text-left">
                  <span className="text-slate-400 font-medium block">Total Charge</span>
                  <div className="flex items-center gap-2 mt-1">
                    <Coins className="w-6 h-6 text-indigo-400" />
                    <span className="text-4xl font-bold text-indigo-400">
                      €{totalCost.toFixed(2)}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="bg-indigo-600/10 border border-indigo-500/30 rounded-2xl p-6">
            <h3 className="text-indigo-400 font-bold text-sm mb-2 flex items-center gap-2">
              <Info className="w-4 h-4" />
              How it works
            </h3>
            <p className="text-xs text-slate-400 leading-relaxed">
              Our advanced Gemini 2.5 Flash Native AI monitors your facial micro-expressions and audio cues in real-time. 
              The observer detects spontaneous laughter and logs each instance. Please maintain good lighting for optimal accuracy.
            </p>
          </div>
        </div>
      </main>

      {/* Footer */}
      <footer className="mt-auto pt-12 text-center text-slate-600 text-xs">
        <p>&copy; 2024 LaughMeter AI Solutions. All rights reserved.</p>
        <p className="mt-1 font-mono">POWERED BY GEMINI LIVE API</p>
      </footer>
    </div>
  );
};

export default App;
