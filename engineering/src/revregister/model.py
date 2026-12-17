"""Contract for manifests and explicit review of located changes."""

from collections import Counter, defaultdict
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator

from .geometry import area
from .util import MAX_PAGES, MAX_TAGS, Problem, digest

Name = Annotated[
    str,
    StringConstraints(
        strip_whitespace=True, min_length=1, max_length=140, pattern=r"^[^\x00-\x1f\x7f]+$"
    ),
]
Tag = Annotated[
    str,
    StringConstraints(
        strip_whitespace=True, min_length=1, max_length=96, pattern=r"^[^\x00-\x1f\x7f]+$"
    ),
]
Box = tuple[float, float, float, float]
Note = Annotated[str, StringConstraints(strip_whitespace=True, max_length=2000)]
MUTATIONS = {"added", "removed", "renamed", "relocated", "modified"}


class Model(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)


class Pair(Model):
    sheet: Name
    before: int | None = Field(default=None, ge=1, le=MAX_PAGES, strict=True)
    after: int | None = Field(default=None, ge=1, le=MAX_PAGES, strict=True)
    tags: list[Tag] = Field(default_factory=list, max_length=MAX_TAGS)


class Manifest(Model):
    name: Name
    before_revision: Name
    after_revision: Name
    pairs: list[Pair] | None = Field(default=None, min_length=1, max_length=MAX_PAGES * 2)
    revision_cell: Box | None = None
    previous: str | None = Field(default=None, pattern=r"^[0-9a-f]{32}$")

    @model_validator(mode="after")
    def different(self):
        b = self.revision_cell
        if b and (not all(0 <= x <= 1 for x in b) or not 0 < area(b) <= 0.005):
            raise ValueError("The revision cell must occupy at most 0.5% of the displayed page")
        if self.before_revision == self.after_revision:
            raise ValueError("Use distinct revision labels")
        return self

    def resolve(self, old: int, new: int) -> list[Pair]:
        if self.pairs is None:
            return [
                Pair(
                    sheet=f"Sheet {i:03}", before=i if i <= old else None, after=i if i <= new else None
                )
                for i in range(1, max(old, new) + 1)
            ]
        if len({p.sheet.casefold() for p in self.pairs}) != len(self.pairs):
            raise Problem("Each sheet identifier must be unique")
        if any(not (p.before or p.after) for p in self.pairs):
            raise Problem("Each sheet must reference a page")
        if sum(len(p.tags) for p in self.pairs) > 100000:
            raise Problem("This register exceeds the package limit")
        for key, n in [("before", old), ("after", new)]:
            pages = sorted(getattr(i, key) for i in self.pairs if getattr(i, key) is not None)
            if pages != list(range(1, n + 1)):
                raise Problem(f"Every {key} page must appear exactly once in the sheet map")
        return self.pairs


def center(b):
    return ((b[0] + b[2]) / 2, (b[1] + b[3]) / 2)


def dist(a, b):
    x, y = center(a)
    xx, yy = center(b)
    return max(abs(x - xx), abs(y - yy))


def near_edit(a, b):
    if len(a) < 3 or len(b) < 3 or abs(len(a) - len(b)) > 1:
        return False
    if len(a) == len(b):
        return sum(x != y for x, y in zip(a, b)) == 1
    if len(a) > len(b):
        a, b = b, a
    i = next((i for i, (x, y) in enumerate(zip(a, b)) if x != y), len(a))
    return a[i:] == b[i + 1 :]


def records(page):
    found = defaultdict(list)
    if page:
        for i, row in enumerate(page["occurrences"]):
            found[row["tag"]].append(i)
    return found


def compare(before, after, tags):
    left, right = records(before), records(after)
    refs = Counter(tags)
    keys = set(left) | set(right) | set(refs)
    if len(keys) > 25000:
        raise Problem("Too many candidate identifiers on one sheet")
    findings = []

    def add(tag, other=None):
        second = other or tag
        olds = left.get(tag, [])
        news = right.get(second, [])
        flags = set()
        old = [before["occurrences"][i] for i in olds]
        new = [after["occurrences"][i] for i in news]
        for entry in old + new:
            flags.update(entry["flags"])
        if any(refs[key] > 1 for key in (tag, second)):
            flags.add("duplicate_register_key")
        if (tag in refs and not any(ch.isalpha() for ch in tag)) or (
            tag in refs and not any(ch.isdigit() for ch in tag)
        ):
            flags.add("ambiguous_identifier")
        if refs and (tag not in refs or second not in refs):
            flags.add("outside_register")
        if max(len(olds), len(news)) > 1:
            flags.add("multiple_locations")
        if other:
            flags.add("possible_rename")
        if not olds and not news:
            flags.add("not_located")
        if (
            not olds
            and not news
            or flags.intersection(
                {
                    "duplicate_register_key",
                    "ambiguous_identifier",
                    "multiple_locations",
                    "check_bounds",
                    "hidden_text",
                }
            )
        ):
            kind = "uncertain"
        elif other:
            kind = "renamed"
        elif not olds:
            kind = "added"
        elif not news:
            kind = "removed"
        elif dist(old[0]["box"], new[0]["box"]) > 0.012:
            kind = "relocated"
        elif flags or any(p and p["flags"] for p in (before, after)):
            kind = "uncertain"
        else:
            kind = "unchanged"
        findings.append(
            {
                "id": digest([tag, second])[:20],
                "label": tag,
                "old": tag if olds else None,
                "new": second if news else None,
                "before": olds,
                "after": news,
                "flags": sorted(flags),
                "kind": kind,
            }
        )

    # Pair only uniquely supported one-edit alternatives at almost the same position.
    bins = defaultdict(list)

    def cell(box):
        return tuple(int(v * 100) for v in center(box))

    for key in sorted(set(right) - set(left)):
        if len(right[key]) == 1 and refs[key] < 2:
            bins[cell(after["occurrences"][right[key][0]]["box"])].append(key)
    choices = defaultdict(list)
    inverse = Counter()
    for key in sorted(set(left) - set(right)):
        if len(left[key]) != 1 or refs[key] > 1:
            continue
        box = before["occurrences"][left[key][0]]["box"]
        x, y = cell(box)
        for u in range(x - 1, x + 2):
            for v in range(y - 1, y + 2):
                for target in bins.get((u, v), ()):
                    if (
                        near_edit(key, target)
                        and dist(box, after["occurrences"][right[target][0]]["box"]) < 0.009
                    ):
                        choices[key].append(target)
                        inverse[target] += 1
    paired = set()
    for key, opts in choices.items():
        if len(opts) == 1 and inverse[opts[0]] == 1:
            add(key, opts[0])
            paired.update([key, opts[0]])
    for key in sorted(keys - paired):
        add(key)
    order = ["renamed", "uncertain", "removed", "added", "relocated", "unchanged"]
    return sorted(findings, key=lambda v: (order.index(v["kind"]), v["label"]))


class Decision(Model):
    id: Name
    outcome: Literal[
        "added", "removed", "relocated", "renamed", "modified", "unchanged", "excluded", "uncertain"
    ]
    old: Tag | None = None
    new: Tag | None = None
    old_box: Box | None = None
    new_box: Box | None = None
    note: Note = ""

    @model_validator(mode="after")
    def check(self):
        for name in ("old_box", "new_box"):
            box = getattr(self, name)
            if box is not None and (area(box) <= 0 or not all(0 <= x <= 1 for x in box)):
                raise ValueError("Evidence boxes must have area within the page")
        return self


class Review(Model):
    version: int = Field(ge=0, strict=True)
    decisions: list[Decision] = Field(max_length=26000)
    note: Note = ""
    finish: bool = False

    def validate_against(self, sheet):
        findings = {i["id"]: i for i in sheet["findings"]}
        selected = set()
        for d in self.decisions:
            if d.id in selected:
                raise Problem("A decision can appear only once")
            selected.add(d.id)
            original = findings.get(d.id)
            if not original and not d.id.startswith("manual-"):
                raise Problem("Unknown finding")
            if d.outcome == "uncertain":
                if self.finish:
                    raise Problem("Resolve all uncertainties before completing review")
                continue
            if d.outcome == "excluded":
                if not original or not d.note:
                    raise Problem("Excluding a finding needs a reason")
                continue
            if (
                not original
                or original["flags"]
                or original["kind"] != d.outcome
                or original["old"] != d.old
                or original["new"] != d.new
                or d.outcome == "modified"
            ) and not d.note:
                raise Problem("Explain corrections and ambiguous evidence")
            for side, val, box, omitted in [
                ("before", d.old, d.old_box, "added"),
                ("after", d.new, d.new_box, "removed"),
            ]:
                if d.outcome == omitted:
                    if val is not None or box is not None:
                        raise Problem(f"A {d.outcome} decision cannot include {side} evidence")
                    continue
                if not sheet.get(side) or not val or not box:
                    raise Problem(f"Provide a tag and source region on the {side} sheet")
                if (
                    original
                    and not d.note
                    and not any(
                        loc["tag"] == val and tuple(loc["box"]) == box
                        for loc in sheet[side]["occurrences"]
                    )
                ):
                    raise Problem("A manually chosen region needs a review note")
            if d.outcome in ("unchanged", "relocated") and d.old != d.new:
                raise Problem("Different IDs require a new decision")
            if d.outcome == "renamed" and d.old == d.new:
                raise Problem("Renaming requires distinct identifiers")
        if self.finish:
            if not set(findings) <= selected:
                raise Problem("Complete a decision for every finding")
            if (sheet["warnings"] or not findings) and not self.note:
                raise Problem("Explain the sheet inspection before signing")
        accepted = [
            (i.outcome, i.old, i.new, i.old_box, i.new_box)
            for i in self.decisions
            if i.outcome in MUTATIONS
        ]
        if len(set(accepted)) != len(accepted):
            raise Problem("Duplicate change with the same source evidence")


class Transition(Model):
    version: int = Field(ge=0, strict=True)
    note: Note = ""


class Work(Model):
    action: Literal["start", "stop", "add"]
    seconds: int = Field(default=0, ge=0, le=604800, strict=True)
    reason: Note = ""
