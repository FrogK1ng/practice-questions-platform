interface OptionShuffleToggleProps {
  checked: boolean
  disabled?: boolean
  onChange: (checked: boolean) => void
}

/**
 * Shared toggle for new practice rounds and new paper exams. The generated
 * option order is stored on that session / exam, so this choice does not leak
 * back into the imported bank or change existing rounds.
 */
export function OptionShuffleToggle({
  checked,
  disabled = false,
  onChange,
}: OptionShuffleToggleProps) {
  return (
    <label className="paper-ignore-toggle option-shuffle-toggle">
      <input
        type="checkbox"
        aria-label="打乱选择题选项"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span>
        <strong>打乱选择题选项</strong>
        <small>
          开始或生成时随机打乱单选题、多选题的选项顺序，选项字母按新顺序重排；每轮固定，刷新或继续不会重新打乱。判断题和文字题不受影响。
        </small>
      </span>
    </label>
  )
}
