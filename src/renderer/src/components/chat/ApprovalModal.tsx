import React from 'react';
import { ShieldAlert, Check, X, AlertTriangle } from 'lucide-react';
import { useAgentStore } from '../../store/agentStore';

export const ApprovalModal: React.FC = () => {
  const { pendingApproval, respondApproval } = useAgentStore();

  if (!pendingApproval) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="grad-border grad-border-gold rounded-2xl max-w-md w-full p-4 flex flex-col gap-3" style={{ ["--gb-fill" as any]: "rgba(5,11,26,0.98)" }}>
        <div className="flex items-center gap-2 text-amber-400">
          <ShieldAlert size={20} />
          <h3 className="text-sm font-bold">Execution Approval Requested</h3>
        </div>

        <p className="text-xs text-slate-300">
          MONOAGENT is requesting approval before running a high-impact operation:
        </p>

        <div className="bg-[#090d16] border border-[#1e293b] rounded p-2.5 flex flex-col gap-1">
          <span className="text-[10px] text-amber-400/90 font-mono font-bold uppercase">
            Risk: {pendingApproval.riskLevel}
          </span>
          <code className="text-xs text-cyan-300 font-mono break-all">
            {pendingApproval.command}
          </code>
        </div>

        <p className="text-[11px] text-slate-400 italic">
          {pendingApproval.description || 'Review the command before authorizing execution.'}
        </p>

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#1e293b]">
          <button
            onClick={() => respondApproval(false)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-slate-300 hover:bg-[#131b2e] transition-colors"
          >
            <X size={14} />
            Reject
          </button>
          <button
            onClick={() => respondApproval(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-amber-600 hover:bg-amber-500 text-white transition-colors"
          >
            <Check size={14} />
            Authorize Execution
          </button>
        </div>
      </div>
    </div>
  );
};

