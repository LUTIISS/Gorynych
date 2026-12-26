import { Eye, EyeOff } from "lucide-react";
import { type FormEvent, useState } from "react";
import { makeCodes, type Proof, setPassword } from "@/api/calls";
import { problemText } from "@/api/request";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { useEntrance, whereItIs } from "@/entrance/entrance-settings";
import { CodesOnPaper } from "@/entrance/paper";
import { showNotice } from "@/state/notice";
import { text } from "@/text";

/** Setting or changing the password, taking it away, or making new codes. All of it is asked for in the same way. */
export type What = "password" | "password-gone" | "codes";

interface EntranceDialogProps {
  /** Nothing while it is closed. */
  what: What | undefined;
  onClose(): void;
}

export function EntranceDialog({ what, onClose }: EntranceDialogProps) {
  const words = text.entrance;
  const [last, setLast] = useState(what);
  if (what && what !== last) setLast(what);
  const { stands } = useEntrance();
  const [codes, setCodes] = useState<string[]>();
  const [isKept, setKept] = useState(false);
  const [warns, setWarns] = useState(false);
  const titles = {
    password: stands?.setAt === undefined ? words.form.setTitle : words.form.changeTitle,
    "password-gone": words.form.removeTitle,
    codes: words.form.codesTitle,
  };
  const close = () => {
    // They are seen once. Whoever touches the page beside it by mistake is told so before they are gone.
    if (codes && !isKept && !warns) return setWarns(true);
    setCodes(undefined);
    setKept(false);
    setWarns(false);
    onClose();
  };
  return (
    <Dialog open={what !== undefined} onClose={close} title={codes ? words.paper.title : titles[last ?? "password"]}>
      {codes ? (
        <CodesOnPaper codes={codes} isKept={isKept} onKept={setKept} warns={warns} onClose={close} />
      ) : last && stands ? (
        <Form key={last} what={last} isSet={stands.setAt !== undefined} onDone={close} onCodes={setCodes} />
      ) : (
        <div role="status" aria-label={text.common.loading} className="skeleton h-40 rounded-xl" />
      )}
    </Dialog>
  );
}

interface FormProps {
  what: What;
  isSet: boolean;
  onDone(): void;
  onCodes(codes: string[]): void;
}

function Form({ what, isSet, onDone, onCodes }: FormProps) {
  const words = text.entrance.form;
  const [password, setNew] = useState("");
  const [proof, setProof] = useState<Proof>({});
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const byTheMac = whereItIs() === "window";
  const isReady = (what !== "password" || password !== "") && (byTheMac || Boolean(proof.old || proof.code));

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || !isReady) return;
    setBusy(true);
    setProblem(undefined);
    try {
      const said = what === "codes" ? await makeCodes(proof) : await setPassword(what === "password" ? password : null, proof);
      if (said.codes) return onCodes(said.codes);
      onDone();
      showNotice(what === "password" ? text.entrance.changed : text.entrance.removed);
    } catch (error) {
      setProblem(problemText(error));
      setBusy(false);
    }
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      {what === "password" ? null : (
        <p className="text-soft-foreground">{what === "codes" ? words.codesText : words.removeText}</p>
      )}
      {/* For the program that keeps the passwords of the person: it wants to know whose this one is */}
      <input type="text" name="username" autoComplete="username" value={window.location.host} readOnly hidden />
      {byTheMac ? null : <WhatOneKnows what={what} proof={proof} onChange={setProof} />}
      {what === "password" ? <NewPassword value={password} onChange={setNew} /> : null}
      {byTheMac ? <p className="text-small text-pretty text-muted-foreground">{words.byTheMac}</p> : null}
      {problem === undefined ? null : (
        <p role="alert" className="text-small text-danger">
          {problem}
        </p>
      )}
      <Button
        type="submit"
        variant={what === "password-gone" ? "danger" : "primary"}
        className="self-start max-sm:w-full"
        disabled={!isReady}
        aria-disabled={busy}
      >
        {busy && byTheMac ? words.asking : what === "codes" ? words.codesGo : what === "password" ? words.save : text.entrance[isSet ? "remove" : "set"]}
      </Button>
    </form>
  );
}

/** The dots help against somebody behind the back, and they hide a slip of the finger as well. */
function NewPassword({ value, onChange }: { value: string; onChange(value: string): void }) {
  const words = text.entrance.form;
  const [seen, setSeen] = useState(false);
  return (
    <div className="flex items-start gap-2">
      <Field
        label={words.new}
        hint={words.newHint}
        type={seen ? "text" : "password"}
        name="new-password"
        autoComplete="new-password"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        className="flex-1"
      />
      {/* As high as the line beside it, under a label as high as that one */}
      <Button
        variant="ghost"
        size="icon"
        className="mt-6"
        aria-pressed={seen}
        aria-label={seen ? words.hide : words.see}
        onClick={() => setSeen(!seen)}
      >
        {seen ? <EyeOff /> : <Eye />}
      </Button>
    </div>
  );
}

/** From a phone a face is not enough: a thief may know the passcode, and that is as good as a face. */
function WhatOneKnows({ what, proof, onChange }: { what: What; proof: Proof; onChange(proof: Proof): void }) {
  const words = text.entrance.form;
  const [forgot, setForgot] = useState(false);
  return (
    <div className="flex flex-col items-start gap-1">
      {forgot ? (
        <Field
          key="code"
          label={words.code}
          hint={words.codeHint}
          value={proof.code ?? ""}
          onChange={(event) => onChange({ code: event.target.value })}
          autoComplete="off"
          autoCapitalize="characters"
          autoCorrect="off"
          spellCheck={false}
          className="w-full [&_input]:font-mono"
        />
      ) : (
        <Field
          key="old"
          label={what === "password" ? words.old : words.now}
          type="password"
          name="password"
          autoComplete="current-password"
          value={proof.old ?? ""}
          onChange={(event) => onChange({ old: event.target.value })}
          className="w-full"
        />
      )}
      <Button
        variant="ghost"
        size="compact"
        className="-ms-3"
        onClick={() => {
          setForgot(!forgot);
          onChange({});
        }}
      >
        {forgot ? words.remembered : words.forgot}
      </Button>
    </div>
  );
}
