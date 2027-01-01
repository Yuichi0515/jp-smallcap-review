"use client";

import { useActionState } from "react";
import { ALL_RULE_TYPES, RULE_LABELS, type RuleSetting, type RuleType } from "@/lib/settings/defaults";
import { REVIEW_WEEKDAYS, toPercent } from "@/lib/settings/validate";
import { saveSettings, type SettingsFormState } from "./actions";

const INITIAL: SettingsFormState = { errors: {}, message: null };

/** 通知の設定フォーム。6 種類を 1 行ずつ並べ、まとめて保存する。 */
export function SettingsForm({ rules }: { rules: Record<RuleType, RuleSetting> }) {
  const [state, action, pending] = useActionState(saveSettings, INITIAL);
  const stopError = state.errors["stop_loss.near_stop_pct"];
  const ratioError = state.errors["volume_surge.ratio"];
  return (
    <form action={action}>
      <table>
        <thead>
          <tr>
            <th>通知</th>
            <th>オン</th>
            <th>優先度</th>
            <th>しきい値</th>
          </tr>
        </thead>
        <tbody>
          {ALL_RULE_TYPES.map((t) => (
            <tr key={t}>
              <td>{RULE_LABELS[t]}</td>
              <td>
                <input
                  type="checkbox"
                  name={t + ".enabled"}
                  defaultChecked={rules[t].enabled}
                  aria-label={RULE_LABELS[t] + "をオンにする"}
                />
              </td>
              <td>
                <select
                  name={t + ".priority"}
                  defaultValue={rules[t].priority}
                  aria-label={RULE_LABELS[t] + "の優先度"}
                >
                  <option value="high">高</option>
                  <option value="mid">中</option>
                  <option value="low">低</option>
                </select>
              </td>
              <td>
                {t === "stop_loss" && (
                  <>
                    <label>
                      損切り接近のしきい値（%）:{" "}
                      <input
                        name="stop_loss.near_stop_pct"
                        defaultValue={String(toPercent(Number(rules.stop_loss.params.near_stop_pct)))}
                        inputMode="decimal"
                      />
                    </label>
                    {stopError && <span role="alert"> {stopError}</span>}
                  </>
                )}
                {t === "volume_surge" && (
                  <>
                    <label>
                      倍率:{" "}
                      <input
                        name="volume_surge.ratio"
                        defaultValue={String(rules.volume_surge.params.ratio)}
                        inputMode="decimal"
                      />
                    </label>
                    {ratioError && <span role="alert"> {ratioError}</span>}
                  </>
                )}
                {t === "review_due" && (
                  <>
                    <label>
                      毎週:{" "}
                      <select
                        name="review_due.weekly_weekday"
                        defaultValue={String(rules.review_due.params.weekly_weekday)}
                      >
                        {REVIEW_WEEKDAYS.map((d, i) => (
                          <option key={d} value={i}>
                            {d}曜日
                          </option>
                        ))}
                      </select>
                    </label>{" "}
                    <label>
                      <input
                        type="checkbox"
                        name="review_due.monthly"
                        defaultChecked={rules.review_due.params.monthly === true}
                      />{" "}
                      月末にも頼む
                    </label>{" "}
                    <label>
                      {/* 保存する前は値が無く、頼む扱い（バッチと同じ） */}
                      <input
                        type="checkbox"
                        name="review_due.proposal"
                        defaultChecked={rules.review_due.params.proposal !== false}
                      />{" "}
                      月初めに改善提案を頼む
                    </label>
                  </>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <button type="submit" disabled={pending}>保存</button>
      {state.message && <p role="alert">{state.message}</p>}
    </form>
  );
}
