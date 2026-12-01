-- 공유 시트지·슬라이드를 프로젝트별로 나누는 두 번째 단계.
--
--   1) 이미 만들어진 문서들의 project_id 를 채운다.
--   2) 문서를 "지우는" 것만 그 프로젝트 멤버로 제한한다.
--
-- 읽기와 쓰기는 일부러 그대로 열어 둔다. 왜 그런지는 맨 아래에 적어 두었다.
-- 이 파일은 20261117153000_documents_project_id.sql 이 먼저 적용돼야 돌아간다.


-- ---------------------------------------------------------------------------
-- 1. project_id 채우기
--
-- 문서 id 는 `<프로젝트id>:sheet` / `<프로젝트id>:deck` 모양이다.
-- 칼럼이 생기기 전에 만들어진 줄은 project_id 가 비어 있으므로,
-- id 앞부분에서 프로젝트를 되찾아 채운다.
--
-- 두 가지를 확인한 줄만 건드린다.
--   · 앞부분이 정말 uuid 모양인지 (아니면 형변환에서 오류가 난다)
--   · 그 프로젝트가 실제로 있는지 (없으면 외래키에 걸린다)
--
-- default-sheet, default-deck 두 줄은 프로젝트 구분이 없던 시절의 것이라
-- 빈 값으로 남는다. 지금은 화면에서 그 두 줄로 들어가는 길이 없다.
-- (프로젝트를 안 고르면 고르는 화면이 뜬다.)
-- ---------------------------------------------------------------------------
update public.documents d
set project_id = split_part(d.id, ':', 1)::uuid
where d.project_id is null
  and split_part(d.id, ':', 1) ~
      '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
  and exists (
    select 1
    from public.projectdata p
    where p.id = split_part(d.id, ':', 1)::uuid
  );


-- ---------------------------------------------------------------------------
-- 2. 권한 정책 쪼개기
--
-- 지금은 documents_all 하나가 읽기·쓰기·지우기를 모두 "누구나"로 열어 두고
-- 있다. 그중 지우기만 떼어내서 그 프로젝트 멤버로 제한한다.
--
-- 지우기를 먼저 막는 이유: 되돌릴 수 없는 유일한 동작이다. anon 키는 브라우저
-- 번들에 들어가므로 사실상 공개된 값인데, 그 키만으로 남의 팀 문서를 통째로
-- 지울 수 있는 상태다. 그리고 앱에는 문서를 지우는 기능이 아예 없어서,
-- 막아도 깨지는 화면이 없다.
--
-- project_id 가 빈 줄(default-sheet, default-deck)은 is_project_member 가
-- 거짓이 되어 아무도 지울 수 없다. 의도한 결과다. 정리는 나중에 손으로 한다.
-- ---------------------------------------------------------------------------
drop policy if exists "documents_all" on public.documents;

create policy "documents_select" on public.documents
  for select using (true);

create policy "documents_insert" on public.documents
  for insert with check (true);

create policy "documents_update" on public.documents
  for update using (true) with check (true);

create policy "documents_delete" on public.documents
  for delete using (public.is_project_member(project_id));


-- ---------------------------------------------------------------------------
-- 읽기·쓰기를 왜 아직 멤버로 제한하지 않는가
--
-- 손님(로그인 안 한 사람)도 documents 에 직접 쓴다. 보기만 하는 손님까지도
-- 그렇다. useCollaboration 이 Yjs 문서가 바뀔 때마다 ydoc_state 를 저장하는데,
-- 남이 고친 내용이 들어와도 "바뀜"으로 세기 때문이다.
--
-- 게다가 손님의 "편집 요청" 자체가 Yjs 안에 들어 있다. 쓰기를 멤버로 막으면
-- 요청이 저장되지 않아서, 팀장이 그때 접속해 있지 않으면 요청을 영영 못 본다.
-- 즉 "팀장이 수락하면 고칠 수 있다"는 기능이 조용히 망가진다.
--
-- 그래서 읽기·쓰기를 제한하려면 먼저 둘 중 하나를 정해야 한다.
--   가) 편집 요청을 Yjs 가 아니라 테이블에 저장한다. 그러면 RLS 로 "수락받은
--       사람"을 표현할 수 있다. 일이 제일 많지만 제대로 된 답이다.
--   나) 손님도 로그인은 하게 한다. 그러면 쓰기를 로그인 사용자로 제한할 수
--       있다. 지금의 "로그인 없이 구경하다 요청" 흐름은 포기한다.
-- ---------------------------------------------------------------------------
