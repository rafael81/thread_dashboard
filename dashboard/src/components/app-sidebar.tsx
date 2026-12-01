import {
  ActivityIcon,
  CalendarClockIcon,
  ChartLineIcon,
  CircleHelpIcon,
  CommandIcon,
  SearchIcon,
  Settings2Icon,
  BadgeCheckIcon,
  BookOpenIcon,
} from "lucide-react"

import { NavMain } from "@/components/nav-main"
import { NavSecondary } from "@/components/nav-secondary"
import { NavUser } from "@/components/nav-user"
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar"

const viewItems = [
  // 2026-12-01: 발굴됨·게시예정·게시됨은 편성 하나로 묶고, 안에서 탭으로 나눠 본다.
  { id: "scheduled", title: "편성", icon: <CalendarClockIcon />, views: ["discovered", "scheduled", "posted"] },
  { id: "performance", title: "성과", icon: <ChartLineIcon /> },
  { id: "automation", title: "자동화", icon: <Settings2Icon /> },
  { id: "home-verified", title: "파란체크 자동댓글", icon: <BadgeCheckIcon /> },
  { id: "service-status", title: "외부 서비스 상태", icon: <ActivityIcon /> },
  { id: "saved-articles", title: "아티클", icon: <BookOpenIcon />, href: "/articles" },
]

export function AppSidebar({
  view,
  onViewChange,
  summary,
  terafabx,
  ...props
}: React.ComponentProps<typeof Sidebar> & {
  view: string
  onViewChange: (view: string) => void
  summary: Record<string, unknown>
  terafabx?: {
    xHandle?: string
    chromePort?: number
    comment?: { enabled?: boolean }
    heart?: { enabled?: boolean }
  }
}) {
  const navMain = viewItems.map((item) => ({
    ...item,
    url: "#",
    isActive: "views" in item && item.views ? item.views.includes(view) : view === item.id,
    badge:
      item.id === "performance"
        ? "조회"
        : item.id === "scheduled"
          ? summary.scheduledCount
          : item.id === "posted"
            ? summary.postedCount
            : item.id === "coupang-performance"
              ? "실적"
              : item.id === "naver-adpost"
                ? "수익"
              : item.id === "automation"
                ? "운영"
                : item.id === "home-verified"
                  ? (terafabx as { homeVerifiedComment?: { postedToday?: number } } | undefined)?.homeVerifiedComment?.postedToday ?? "파란"
                : item.id === "inssider-pending"
                  ? summary.totalCount
                  : item.id === "saved-articles"
                    ? "보기"
                    : "운영",
    onClick: item.href
      ? () => { window.location.assign(item.href); }
      : () => { if (!("views" in item && item.views?.includes(view))) onViewChange(item.id) },
  }))

  const navSecondary = [
    {
      title: "설정",
      url: "#controls",
      icon: <Settings2Icon />,
    },
    {
      title: "검색",
      url: "#queue",
      icon: <SearchIcon />,
    },
    {
      title: "도움말",
      url: "#",
      icon: <CircleHelpIcon />,
    },
  ]

  return (
    <Sidebar collapsible="offcanvas" {...props}>
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              asChild
              className="data-[slot=sidebar-menu-button]:p-1.5!"
            >
              <a href="/discovery">
                <CommandIcon className="size-5!" />
                <span className="text-base font-semibold">Thread Mirror</span>
              </a>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        <NavMain items={navMain} />
        <NavSecondary items={navSecondary} className="mt-auto" />
      </SidebarContent>
      <SidebarFooter>
        <NavUser
          user={{
            // Servers that predate xHandle only ever ran @terafabXai on Chrome 9224.
            name: `@${terafabx?.xHandle || "terafabXai"}`,
            email: `Chrome ${terafabx?.chromePort || 9224}`,
            avatar: "",
          }}
        />
      </SidebarFooter>
    </Sidebar>
  )
}
