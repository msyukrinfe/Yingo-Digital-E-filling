import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error.message || 'เกิดข้อผิดพลาดที่ไม่คาดคิด',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('Application ErrorBoundary caught:', error, info);
  }

  render() {
    if (this.state.hasError) {
      let friendly = 'ระบบไม่สามารถดำเนินการได้ในขณะนี้ กรุณาลองใหม่อีกครั้ง';
      if (this.state.errorMessage.includes('Missing or insufficient permissions')) {
        friendly = 'คุณไม่มีสิทธิ์เข้าถึงข้อมูลส่วนนี้ หรือบัญชีของคุณยังไม่ได้รับอนุมัติสิทธิ์';
      } else if (this.state.errorMessage.includes('Quota exceeded')) {
        friendly = 'การใช้งานฐานข้อมูลถึงขีดจำกัดรายวัน กรุณาติดต่อผู้ดูแลระบบ';
      }

      return (
        <div className="min-h-screen bg-[#F1F5F9] flex items-center justify-center p-6">
          <div className="max-w-lg w-full bg-white border border-slate-200 rounded-xl p-8 text-center shadow-sm">
            <div className="w-12 h-12 rounded-full bg-red-50 text-red-600 flex items-center justify-center mx-auto mb-4">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <h1 className="text-xl font-semibold text-slate-900 mb-2">
              ไม่สามารถแสดงผลหน้าจอนี้ได้
            </h1>
            <p className="text-sm text-slate-600 mb-4">{friendly}</p>
            <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 text-left text-xs font-mono text-slate-600 overflow-auto max-h-36 mb-6">
              {this.state.errorMessage}
            </div>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#1E3A8A] text-white text-sm font-medium rounded-lg hover:bg-[#172554] transition-colors"
            >
              <RefreshCw className="w-4 h-4" />
              โหลดหน้าจอใหม่
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
