import React, { useState, useEffect } from 'react';
import {
  Play,
  RotateCw,
  CheckCircle2,
  XCircle,
  Clock,
  FileCode2,
  Sparkles,
  ChevronRight,
  ChevronDown,
  Terminal,
  Zap,
  TestTube2,
  Filter,
  Globe,
} from 'lucide-react';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { useAgentStore } from '../../store/agentStore';
import { TestResultItem } from '@shared/types';
import { FileIcon } from '../sidebar/FileIcon';

export const AutoTestPanel: React.FC = () => {
  const {
    activeProject,
    testFiles,
    latestTestResult,
    isTestingRunning,
    runWorkspaceTests,
    discoverTests,
    setBottomPanelTab,
    toggleBottomOpen,
  } = useWorkspaceStore();

  const { sendPrompt, setActiveSpecialist } = useAgentStore();

  const [selectedFile, setSelectedFile] = useState<string | null>(null);
  const [filter, setFilter] = useState<'all' | 'failed' | 'passed'>('all');
  const [showRawOutput, setShowRawOutput] = useState(false);
  const [expandedTestId, setExpandedTestId] = useState<string | null>(null);
  const [autoWatch, setAutoWatch] = useState(true);

  useEffect(() => {
    discoverTests();
  }, [activeProject?.path]);

  // Auto-run tests on file change if autoWatch is enabled
  useEffect(() => {
    if (!autoWatch) return;
    const unsub = window.monoagent.fs?.onFileChanges?.((data: { eventType: string; filename: string }) => {
      // ignore git or node_modules
      if (data && data.filename && (data.filename.includes('.git') || data.filename.includes('node_modules'))) return;
      runWorkspaceTests(selectedFile || undefined);
    });
    return () => unsub?.();
  }, [autoWatch, selectedFile, activeProject?.path]);

  const handleRunAll = () => {
    runWorkspaceTests();
  };

  const handleRunFile = (file: string, e?: React.MouseEvent) => {
    e?.stopPropagation();
    setSelectedFile(file);
    runWorkspaceTests(file);
  };

  const handleFixWithAI = (testItem: TestResultItem) => {
    if (!activeProject) return;
    setActiveSpecialist('debugger');
    const prompt = `/fix Automated unit test failed: "${testItem.name}" in file "${testItem.file}".
Error details:
${testItem.error || 'Test failure'}

${testItem.stack ? `Stack Trace:\n${testItem.stack}` : ''}

Please inspect the source code, identify why this test is failing, and fix the implementation so the test passes.`;

    sendPrompt(activeProject.path, prompt);
  };

  const filteredTests = (latestTestResult?.tests || []).filter((t) => {
    if (filter === 'passed') return t.status === 'passed';
    if (filter === 'failed') return t.status === 'failed';
    return true;
  });

  return (
    <div className="wave-tint flex flex-col h-full bg-[#040918] text-slate-200 select-none overflow-hidden font-sans">
      {/* Top Toolbar */}
      <div className="h-9 px-2.5 bg-[#070b16] border-b border-white/[0.08] flex items-center justify-between shrink-0 gap-2">
        <div className="flex items-center gap-2 min-w-0">
          {/* Unified Bottom Dock Switcher */}
          <div className="inline-flex items-center p-0.5 rounded-lg bg-[#04070e] border border-white/[0.07] gap-0.5 shrink-0">
            <button
              type="button"
              onClick={() => setBottomPanelTab('terminal')}
              className="flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] font-medium text-slate-400 hover:text-slate-200 hover:bg-white/[0.04] transition-colors cursor-pointer"
            >
              <Terminal size={11} />
              <span>Terminal</span>
            </button>
            <button
              type="button"
              onClick={() => setBottomPanelTab('preview')}
              className="flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] font-medium text-slate-400 hover:text-slate-200 hover:bg-white/[0.04] transition-colors cursor-pointer"
            >
              <Globe size={11} />
              <span>Browser</span>
            </button>
            <button
              type="button"
              onClick={() => setBottomPanelTab('tests')}
              className="flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] font-semibold text-emerald-200 bg-emerald-500/15 ring-1 ring-emerald-400/35 cursor-pointer"
            >
              <TestTube2 size={11} className="text-emerald-400" />
              <span>AutoTest</span>
            </button>
          </div>

          {/* Status Badge */}
          {latestTestResult && (
            <div className="flex items-center gap-1.5 ml-2">
              <span
                className={`text-[10px] font-mono px-2 py-0.5 rounded-full font-bold flex items-center gap-1 ${
                  latestTestResult.failed === 0
                    ? 'bg-emerald-950/60 text-emerald-300 border border-emerald-500/40'
                    : 'bg-rose-950/60 text-rose-300 border border-rose-500/40'
                }`}
              >
                {latestTestResult.failed === 0 ? (
                  <>
                    <CheckCircle2 size={10} className="text-emerald-400" />
                    <span>{latestTestResult.passed} Passed</span>
                  </>
                ) : (
                  <>
                    <XCircle size={10} className="text-rose-400" />
                    <span>{latestTestResult.failed} Failed</span>
                  </>
                )}
              </span>

              <span className="text-[10px] font-mono text-slate-400 flex items-center gap-1">
                <Clock size={10} />
                <span>{latestTestResult.durationMs}ms</span>
              </span>
            </div>
          )}
        </div>

        {/* Action Controls */}
        <div className="flex items-center gap-2">
          {/* Auto Watch Toggle */}
          <button
            onClick={() => setAutoWatch(!autoWatch)}
            className={`flex items-center gap-1 text-[10px] font-mono px-2 py-1 rounded transition-colors cursor-pointer ${
              autoWatch
                ? 'bg-cyan-950/40 text-cyan-300 border border-cyan-500/40'
                : 'text-slate-500 hover:text-slate-300 border border-transparent'
            }`}
            title="Auto-run tests on file save"
          >
            <Zap size={10} className={autoWatch ? 'text-cyan-400' : 'text-slate-500'} />
            <span>Watch: {autoWatch ? 'ON' : 'OFF'}</span>
          </button>

          {/* Filter Pills */}
          <div className="flex items-center bg-black/40 p-0.5 rounded border border-white/[0.06] text-[10px] font-mono">
            <button
              onClick={() => setFilter('all')}
              className={`px-1.5 py-0.5 rounded ${filter === 'all' ? 'bg-cyan-500/20 text-cyan-300 font-bold' : 'text-slate-400'}`}
            >
              All
            </button>
            <button
              onClick={() => setFilter('passed')}
              className={`px-1.5 py-0.5 rounded ${filter === 'passed' ? 'bg-emerald-500/20 text-emerald-300 font-bold' : 'text-slate-400'}`}
            >
              Pass
            </button>
            <button
              onClick={() => setFilter('failed')}
              className={`px-1.5 py-0.5 rounded ${filter === 'failed' ? 'bg-rose-500/20 text-rose-300 font-bold' : 'text-slate-400'}`}
            >
              Fail
            </button>
          </div>

          {/* Toggle Raw Terminal Output */}
          <button
            onClick={() => setShowRawOutput(!showRawOutput)}
            className={`p-1 rounded text-slate-400 hover:text-slate-200 transition-colors cursor-pointer ${
              showRawOutput ? 'bg-white/[0.08] text-cyan-300' : ''
            }`}
            title="Toggle Raw Terminal Output"
          >
            <Terminal size={12} />
          </button>

          {/* Run Button */}
          <button
            onClick={handleRunAll}
            disabled={isTestingRunning}
            className="flex items-center gap-1 px-2.5 py-1 rounded-md bg-emerald-600 hover:bg-emerald-500 text-slate-950 font-bold text-xs transition-all shadow-md shadow-emerald-950/50 cursor-pointer disabled:opacity-50"
          >
            {isTestingRunning ? (
              <RotateCw size={12} className="animate-spin" />
            ) : (
              <Play size={12} fill="currentColor" />
            )}
            <span>{isTestingRunning ? 'Testing...' : 'Run All'}</span>
          </button>

          <button
            type="button"
            onClick={toggleBottomOpen}
            className="p-1.5 text-slate-400 hover:text-slate-200 hover:bg-white/[0.06] rounded-lg transition-colors cursor-pointer"
            title="Collapse Bottom Panel"
          >
            <ChevronDown size={13} />
          </button>
        </div>
      </div>

      {/* Main Body */}
      <div className="flex-1 flex overflow-hidden">
        {/* Left: Discovered Test Files */}
        <div className="w-52 border-r border-white/[0.08] bg-[#060a14] flex flex-col shrink-0 select-none">
          <div className="px-3 py-1.5 text-[10px] font-mono uppercase tracking-wider text-slate-400 border-b border-white/[0.06] flex items-center justify-between">
            <span>Test Suites ({testFiles.length})</span>
            <button
              onClick={() => discoverTests()}
              className="text-slate-400 hover:text-cyan-400 transition-colors"
              title="Rescan test files"
            >
              <RotateCw size={10} />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-1 space-y-0.5">
            {testFiles.length === 0 ? (
              <div className="p-3 text-xs text-slate-500 text-center font-mono">
                No test files (*.test.*) found in workspace
              </div>
            ) : (
              testFiles.map((file) => {
                const isSelected = selectedFile === file;
                const fileName = file.split('/').pop() || file;
                return (
                  <div
                    key={file}
                    onClick={() => setSelectedFile(isSelected ? null : file)}
                    className={`group flex items-center justify-between px-2 py-1.5 rounded text-xs cursor-pointer transition-all ${
                      isSelected
                        ? 'bg-cyan-950/40 text-cyan-300 border border-cyan-500/30 font-medium'
                        : 'text-slate-300 hover:bg-white/[0.04]'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      <FileIcon name={fileName} size={13} />
                      <span className="truncate font-mono text-[11px]">{fileName}</span>
                    </div>

                    <button
                      onClick={(e) => handleRunFile(file, e)}
                      className="opacity-0 group-hover:opacity-100 p-0.5 text-emerald-400 hover:text-emerald-300 transition-opacity"
                      title="Run this test file"
                    >
                      <Play size={11} fill="currentColor" />
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Right: Tests List / Raw Output */}
        <div className="flex-1 flex flex-col overflow-hidden bg-[#050811]">
          {showRawOutput ? (
            <div className="flex-1 overflow-auto p-3 font-mono text-xs text-slate-300 bg-[#04060c] whitespace-pre-wrap selection:bg-cyan-500/30">
              {latestTestResult?.rawOutput || 'No output recorded.'}
            </div>
          ) : (
            <div className="flex-1 overflow-y-auto p-3 space-y-1.5">
              {!latestTestResult && !isTestingRunning && (
                <div className="h-full flex flex-col items-center justify-center text-center p-6 text-slate-500">
                  <TestTube2 size={36} className="text-emerald-500/30 mb-2" />
                  <div className="text-sm font-semibold text-slate-300 mb-1">Ultra-Fast Autonomous Test Engine</div>
                  <p className="text-xs text-slate-500 max-w-sm mb-4">
                    Run all unit tests in milliseconds using Node's zero-dependency native test harness.
                  </p>
                  <button
                    onClick={handleRunAll}
                    className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-slate-950 font-bold text-xs transition-all shadow-md shadow-emerald-950/50 cursor-pointer flex items-center gap-1.5"
                  >
                    <Play size={12} fill="currentColor" />
                    <span>Run All Tests</span>
                  </button>
                </div>
              )}

              {isTestingRunning && (
                <div className="h-full flex flex-col items-center justify-center text-center p-6 text-slate-400 font-mono text-xs">
                  <RotateCw size={24} className="animate-spin text-emerald-400 mb-2" />
                  <span>Executing test suites at maximum speed...</span>
                </div>
              )}

              {latestTestResult && !isTestingRunning && (
                <>
                  {filteredTests.length === 0 ? (
                    <div className="p-4 text-xs text-slate-500 text-center font-mono">
                      No tests match filter "{filter}".
                    </div>
                  ) : (
                    filteredTests.map((test) => {
                      const isExpanded = expandedTestId === test.id;
                      const isFail = test.status === 'failed';
                      return (
                        <div
                          key={test.id}
                          className={`rounded-lg border p-2 text-xs transition-all ${
                            isFail
                              ? 'bg-rose-950/20 border-rose-500/30 text-rose-200'
                              : 'bg-white/[0.02] border-white/[0.06] text-slate-300 hover:border-white/[0.12]'
                          }`}
                        >
                          <div
                            onClick={() => setExpandedTestId(isExpanded ? null : test.id)}
                            className="flex items-center justify-between cursor-pointer"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              {isFail ? (
                                <XCircle size={14} className="text-rose-400 shrink-0" />
                              ) : (
                                <CheckCircle2 size={14} className="text-emerald-400 shrink-0" />
                              )}
                              <span className="font-mono font-medium truncate">{test.name}</span>
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              <span className="text-[10px] font-mono text-slate-500">{test.durationMs}ms</span>
                              {isFail && (
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleFixWithAI(test);
                                  }}
                                  className="flex items-center gap-1 px-2 py-0.5 rounded bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-300 border border-cyan-500/40 text-[10px] font-semibold transition-all shadow-xs cursor-pointer"
                                  title="Autonomous AI Test Healer"
                                >
                                  <Sparkles size={10} className="text-cyan-400" />
                                  <span>Auto-Fix</span>
                                </button>
                              )}
                              {isFail && (isExpanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />)}
                            </div>
                          </div>

                          {/* Failure Details & Stack Trace */}
                          {isFail && isExpanded && (
                            <div className="mt-2 pt-2 border-t border-rose-500/20 font-mono text-[11px] space-y-1">
                              {test.error && <div className="text-rose-300 font-semibold">{test.error}</div>}
                              {test.stack && (
                                <pre className="p-2 rounded bg-black/50 text-rose-400 text-[10px] overflow-x-auto whitespace-pre-wrap">
                                  {test.stack}
                                </pre>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

