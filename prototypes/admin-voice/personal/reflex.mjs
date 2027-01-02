function heavyRequest(text) {
  return (
    text.length > 110 ||
    text.trim().split(/\s+/).length > 18 ||
    /\b(and|then|also|or|but|why|how|compare|explain|think|analyse|analyze|review|research|write|draft|plan|prioriti[sz]e|recommend|summari[sz]e|strategy|detail|decide|debug|code|because|instead|except|not|never|don't|actually|tomorrow|yesterday|week|month)\b/i.test(
      text,
    )
  );
}

export function taskPreview(text, tasks) {
  const task = text
    .trim()
    .replace(/^(?:hey )?jarvis[, ]+/i, "")
    .match(
      /^(?:please )?(?:add (?:a )?task[,: ]+(.+)|(?:put|add) (.+?) (?:on|to) my (?:task|to[ -]?do) list)[.!?]*$/i,
    );
  if (task && !heavyRequest(text) && !text.trim().endsWith("?")) {
    const item = (task[1] || task[2]).trim();
    if (item)
      return {
        message: "Add task? " + item,
        confirmLabel: "Add task",
        run: async () => {
          tasks.update({ type: "add", text: item });
          return "On your list: " + item;
        },
      };
  }
  return null;
}
