import { Check, ChevronDown } from "lucide-react";
import { useEffect, useId, useRef } from "react";
import { Button } from "./ui/button";

type Props = {
  availableRules: { id: number; name: string; isActive: boolean }[];
  selectedRuleIds: number[];
  updateRuleIds: (ids: number[]) => void;
  rulesOpen: boolean;
  setRulesOpen: (open: boolean | ((previous: boolean) => boolean)) => void;
  isPending: boolean;
  isError: boolean;
  isSuccess: boolean;
  retry: () => void;
};

function CheckboxMark({ checked }: { checked: boolean }) {
  return (
    <span aria-hidden="true" className={`inline-flex size-4 shrink-0 items-center justify-center rounded-none border ${checked ? "border-sky-400 bg-sky-100 text-sky-700" : "border-sky-300 bg-white"}`}>
      {checked && <Check className="size-3" strokeWidth={2} />}
    </span>
  );
}

export function RecognitionRulePicker({ availableRules, selectedRuleIds, updateRuleIds, rulesOpen,
  setRulesOpen, isPending, isError, isSuccess, retry }: Props) {
  const optionsId = useId();
  const rulePicker = useRef<HTMLFieldSetElement>(null);
  const ruleTrigger = useRef<HTMLButtonElement>(null);
  const selectedRules = availableRules.filter(rule => selectedRuleIds.includes(rule.id));
  const allRulesSelected = availableRules.length > 0 && selectedRuleIds.length === availableRules.length;

  useEffect(() => {
    if (!rulesOpen) return;
    function closeOnOutsidePointer(event: PointerEvent) {
      if (event.target instanceof Node && !rulePicker.current?.contains(event.target)) setRulesOpen(false);
    }
    document.addEventListener("pointerdown", closeOnOutsidePointer, true);
    return () => document.removeEventListener("pointerdown", closeOnOutsidePointer, true);
  }, [rulesOpen, setRulesOpen]);

  return (
    <fieldset
      ref={rulePicker}
      className="min-w-0 space-y-2"
      onBlur={event => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setRulesOpen(false);
      }}
      onKeyDown={event => {
        if (rulesOpen && event.key === "Escape") {
          event.preventDefault();
          setRulesOpen(false);
          ruleTrigger.current?.focus();
        }
      }}
    >
      <legend className="text-sm font-medium">认账规则（至少选择一项）</legend>
      {isPending && <p role="status" className="text-sm">正在加载认账规则…</p>}
      {isError && (
        <div className="flex items-center gap-2">
          <p role="alert" className="text-sm text-red-700">无法加载认账规则</p>
          <Button type="button" variant="outline" onClick={() => retry()}>重试</Button>
        </div>
      )}
      {isSuccess && availableRules.length === 0 && <p className="text-sm">当前没有明细认账规则</p>}
      {availableRules.length > 0 && (
        <div className="relative">
          <Button
            ref={ruleTrigger}
            type="button"
            variant="outline"
            className="w-full justify-between"
            aria-expanded={rulesOpen}
            aria-controls={rulesOpen ? optionsId : undefined}
            onClick={() => setRulesOpen(open => !open)}
          >
            {rulesOpen || !selectedRuleIds.length ? "请选择认账规则" : `已选 ${selectedRuleIds.length} 项认账规则`}
            <ChevronDown aria-hidden="true" />
          </Button>
          {rulesOpen && (
            <div id={optionsId} className="absolute inset-x-0 top-full z-10 max-h-40 overflow-y-auto rounded-lg border border-sky-100 bg-white p-1 shadow-lg">
              <button
                type="button"
                role="checkbox"
                aria-checked={allRulesSelected}
                onClick={() => updateRuleIds(allRulesSelected ? [] : availableRules.map(rule => rule.id))}
                className="flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm font-medium hover:bg-sky-50 focus-visible:outline focus-visible:outline-sky-600"
              >
                <CheckboxMark checked={allRulesSelected} />
                全选
              </button>
              {availableRules.map(rule => {
                const checked = selectedRuleIds.includes(rule.id);
                return (
                  <button
                    key={rule.id}
                    type="button"
                    role="checkbox"
                    aria-checked={checked}
                    className="flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-sky-50 focus-visible:outline focus-visible:outline-sky-600"
                    onClick={() => updateRuleIds(checked
                      ? selectedRuleIds.filter(id => id !== rule.id)
                      : [...selectedRuleIds, rule.id])}
                  >
                    <CheckboxMark checked={checked} />
                    <span className="min-w-0 break-words">{rule.name}</span>
                    {!rule.isActive && <span className="shrink-0 text-xs text-slate-500">已停用</span>}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
      {selectedRules.length > 0 && (
        <ul aria-label="已选认账规则" className="max-h-24 list-disc space-y-1 overflow-y-auto pl-5 text-sm text-slate-600">
          {selectedRules.map(rule => (
            <li key={rule.id} className="break-words">{rule.name}</li>
          ))}
        </ul>
      )}
    </fieldset>
  );
}
