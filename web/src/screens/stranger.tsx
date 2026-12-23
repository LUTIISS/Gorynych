import { type FormEvent, useState } from "react";
import { useLocation } from "wouter";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { codeOfLink } from "@/lib/link";
import { Calm } from "@/screens/calm";
import { text } from "@/text";

/**
 * This browser is not connected. The field is not a luxury: on an iPhone the page added to the home screen keeps
 * its own cookies, and a link opened from the camera goes to Safari, so there is no other way to bring it here.
 */
export function StrangerScreen() {
  const [, navigate] = useLocation();
  const [link, setLink] = useState("");
  const [problem, setProblem] = useState<string>();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const code = codeOfLink(link);
    if (code) navigate(`/connect#${code}`);
    else setProblem(text.stranger.notALink);
  };

  return (
    <Calm title={text.stranger.title} lead={text.stranger.text}>
      <form onSubmit={submit} className="flex flex-col gap-3">
        <Field
          label={text.stranger.linkLabel}
          value={link}
          onChange={(event) => {
            setLink(event.target.value);
            setProblem(undefined);
          }}
          problem={problem}
          inputMode="url"
          autoComplete="off"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="go"
        />
        <Button type="submit" disabled={!link.trim()}>
          {text.stranger.go}
        </Button>
      </form>
    </Calm>
  );
}
