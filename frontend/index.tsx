import './style.css';
import React, { useEffect, useRef, useState } from 'react';
import { MagnifyingGlassPlusIcon, MagnifyingGlassMinusIcon, CrosshairIcon, ArrowSquareOutIcon, XIcon } from '@phosphor-icons/react';
import { initializeBlock, useBase, useRecords, expandRecord, useCustomProperties } from '@airtable/blocks/interface/ui';
import { FieldType, Field, Table, Base } from '@airtable/blocks/interface/models';
import * as d3 from 'd3';

interface NodeData extends d3.SimulationNodeDatum {
    id: string;
    name: string;
    connections: string[];
    meetings: string[];
    gender: string | null;
    avatarUrl: string | null;
    nodeType: 'person' | 'meeting';
}

interface LinkData extends d3.SimulationLinkDatum<NodeData> {
    source: string | NodeData;
    target: string | NodeData;
    type: 'connection' | 'meeting-attendance';
}

function getCustomProperties(base: Base) {
    const defaultPeopleTable = base.getTableByIdIfExists('tblv586VrZKv3HlWz') ?? base.tables[0];
    const defaultMeetingsTable = base.getTableByIdIfExists('tblRAiQMovzpZI3vA') ?? base.tables[1] ?? base.tables[0];
    const isMultipleRecordLinksField = (field: { config: { type: FieldType } }) =>
        field.config.type === FieldType.MULTIPLE_RECORD_LINKS;
    const isSingleSelectField = (field: { config: { type: FieldType } }) =>
        field.config.type === FieldType.SINGLE_SELECT;
    const isMultipleAttachmentsField = (field: { config: { type: FieldType } }) =>
        field.config.type === FieldType.MULTIPLE_ATTACHMENTS;

    return [
        {
            key: 'peopleTable',
            label: '人员表',
            type: 'table' as const,
            defaultValue: defaultPeopleTable,
        },
        {
            key: 'meetingsTable',
            label: '会议表',
            type: 'table' as const,
            defaultValue: defaultMeetingsTable,
        },
        {
            key: 'connectionsField',
            label: '人员表：关系字段',
            type: 'field' as const,
            table: defaultPeopleTable,
            shouldFieldBeAllowed: isMultipleRecordLinksField,
            defaultValue: defaultPeopleTable.getFieldIfExists('fldWQ1f2rtXxWfPdk') ?? undefined,
        },
        {
            key: 'participantsField',
            label: '会议表：参与者字段',
            type: 'field' as const,
            table: defaultMeetingsTable,
            shouldFieldBeAllowed: isMultipleRecordLinksField,
            defaultValue: defaultMeetingsTable.getFieldIfExists('fldWPMEzAw6tprvP9') ?? undefined,
        },
        {
            key: 'genderField',
            label: '人员表：性别字段',
            type: 'field' as const,
            table: defaultPeopleTable,
            shouldFieldBeAllowed: isSingleSelectField,
            defaultValue: defaultPeopleTable.getFieldIfExists('fldWCKmiBWB22Og8a') ?? undefined,
        },
        {
            key: 'avatarField',
            label: '人员表：头像字段',
            type: 'field' as const,
            table: defaultPeopleTable,
            shouldFieldBeAllowed: isMultipleAttachmentsField,
            defaultValue: defaultPeopleTable.getFieldIfExists('fldpSF4lxOM3nNa70') ?? undefined,
        },
        {
            key: 'enableExpandRecord',
            label: '点击查看记录详情',
            type: 'boolean' as const,
            defaultValue: true,
        },
    ];
}

function NetworkVisualization(): React.ReactElement {
    const base = useBase();
    const { customPropertyValueByKey } = useCustomProperties(getCustomProperties);
    const enableExpandRecord = customPropertyValueByKey.enableExpandRecord as boolean;
    const containerRef = useRef<HTMLDivElement>(null);
    const svgRef = useRef<SVGSVGElement>(null);
    const [dimensions, setDimensions] = useState({ width: 800, height: 600 });
    const [showDirectConnections, setShowDirectConnections] = useState(true);
    const [showMeetings, setShowMeetings] = useState(true);
    const [showMeetingNodes, setShowMeetingNodes] = useState(true);
    const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
    const [selectedNodeData, setSelectedNodeData] = useState<NodeData | null>(null);

    // Refs for persisting state across re-renders
    const nodeStateRef = useRef<Map<string, { x?: number; y?: number; fx?: number | null; fy?: number | null }>>(new Map());
    const zoomTransformRef = useRef<d3.ZoomTransform>(d3.zoomIdentity);
    const zoomRef = useRef<d3.ZoomBehavior<SVGSVGElement, unknown> | null>(null);

    const configuredPeopleTable = customPropertyValueByKey.peopleTable as Table | null;
    const configuredMeetingsTable = customPropertyValueByKey.meetingsTable as Table | null;
    const peopleTable = configuredPeopleTable ?? base.tables[0]!;
    const meetingsTable = configuredMeetingsTable ?? base.tables[1] ?? base.tables[0]!;

    const peopleRecords = useRecords(peopleTable);
    const meetingsRecords = useRecords(meetingsTable);

    useEffect(() => {
        const updateDimensions = () => {
            if (containerRef.current) {
                setDimensions({
                    width: containerRef.current.clientWidth,
                    height: containerRef.current.clientHeight,
                });
            }
        };

        updateDimensions();
        window.addEventListener('resize', updateDimensions);
        return () => window.removeEventListener('resize', updateDimensions);
    }, []);

    useEffect(() => {
        if (!svgRef.current) return;

        const svg = d3.select(svgRef.current);
        const link = svg.selectAll('.links line');
        const node = svg.selectAll('.nodes g');

        link.attr('stroke-opacity', (d) => {
            const linkData = d as LinkData;
            if (!selectedNodeId) return 0.6;
            const sourceId = typeof linkData.source === 'string' ? linkData.source : linkData.source.id;
            const targetId = typeof linkData.target === 'string' ? linkData.target : linkData.target.id;
            return (sourceId === selectedNodeId || targetId === selectedNodeId) ? 0.6 : 0.1;
        });

        const connectedLinks = (link.data() as LinkData[]).filter((l) => {
            const sourceId = typeof l.source === 'string' ? l.source : l.source.id;
            const targetId = typeof l.target === 'string' ? l.target : l.target.id;
            return sourceId === selectedNodeId || targetId === selectedNodeId;
        });

        const connectedNodeIds = new Set<string>();
        connectedLinks.forEach((l) => {
            const sourceId = typeof l.source === 'string' ? l.source : l.source.id;
            const targetId = typeof l.target === 'string' ? l.target : l.target.id;
            connectedNodeIds.add(sourceId);
            connectedNodeIds.add(targetId);
        });

        node.attr('opacity', (d) => {
            const nodeData = d as NodeData;
            if (!selectedNodeId) return 1;
            if (nodeData.id === selectedNodeId) return 1;
            return connectedNodeIds.has(nodeData.id) ? 1 : 0.2;
        });

    }, [selectedNodeId]);

    useEffect(() => {
        if (!svgRef.current || !peopleRecords || peopleRecords.length === 0) return;

        const connectionsField = customPropertyValueByKey.connectionsField as Field | null;
        const participantsField = customPropertyValueByKey.participantsField as Field | null;
        const genderField = customPropertyValueByKey.genderField as Field | null;
        const avatarField = customPropertyValueByKey.avatarField as Field | null;

        const peopleNodes: NodeData[] = peopleRecords.map((record) => {
            const connectionsCellValue = connectionsField ? record.getCellValue(connectionsField) : null;
            const connections = Array.isArray(connectionsCellValue)
                ? connectionsCellValue.map((c: { id: string }) => c.id)
                : [];

            const genderCellValue = genderField ? record.getCellValue(genderField) : null;
            const gender = genderCellValue && typeof genderCellValue === 'object' && 'name' in genderCellValue
                ? (genderCellValue as { name: string }).name
                : null;

            const avatarCellValue = avatarField ? record.getCellValue(avatarField) : null;
            const avatarUrl = Array.isArray(avatarCellValue) && avatarCellValue.length > 0
                ? (avatarCellValue[0] as { url: string }).url
                : null;

            return {
                id: record.id,
                name: record.name || '未命名',
                connections,
                meetings: [],
                gender,
                avatarUrl,
                nodeType: 'person' as const,
            };
        });

        const meetingNodes: NodeData[] = showMeetingNodes && meetingsRecords ? meetingsRecords.map((record) => ({
            id: record.id,
            name: record.name || '未命名会议',
            connections: [],
            meetings: [],
            gender: null,
            avatarUrl: null,
            nodeType: 'meeting' as const,
        })) : [];

        const nodes: NodeData[] = [...peopleNodes, ...meetingNodes];

        // Restore node positions if available
        nodes.forEach(node => {
            const savedState = nodeStateRef.current.get(node.id);
            if (savedState) {
                node.x = savedState.x;
                node.y = savedState.y;
                node.fx = savedState.fx;
                node.fy = savedState.fy;
            }
        });

        const nodeMap = new Map(nodes.map((n) => [n.id, n]));
        const peopleNodeMap = new Map(peopleNodes.map((n) => [n.id, n]));

        const links: LinkData[] = [];
        const linkSet = new Set<string>();

        if (showDirectConnections) {
            peopleNodes.forEach((node) => {
                node.connections.forEach((connId) => {
                    if (peopleNodeMap.has(connId)) {
                        const linkKey = [node.id, connId].sort().join('-');
                        if (!linkSet.has(linkKey)) {
                            linkSet.add(linkKey);
                            links.push({
                                source: node.id,
                                target: connId,
                                type: 'connection',
                            });
                        }
                    }
                });
            });
        }

        if (meetingsRecords && participantsField && showMeetings && showMeetingNodes) {
            meetingsRecords.forEach((meeting) => {
                const participantsCellValue = meeting.getCellValue(participantsField);
                const participants = Array.isArray(participantsCellValue)
                    ? participantsCellValue.map((p: { id: string }) => p.id)
                    : [];

                participants.forEach((personId) => {
                    const personNode = peopleNodeMap.get(personId);
                    if (personNode) {
                        personNode.meetings.push(meeting.id);
                    }

                    if (nodeMap.has(personId) && nodeMap.has(meeting.id)) {
                        const linkKey = `${personId}-${meeting.id}-attendance`;
                        if (!linkSet.has(linkKey)) {
                            linkSet.add(linkKey);
                            links.push({
                                source: personId,
                                target: meeting.id,
                                type: 'meeting-attendance',
                            });
                        }
                    }
                });
            });
        }

        const svg = d3.select(svgRef.current);
        svg.selectAll('*').remove();

        const { width, height } = dimensions;

        const g = svg.append('g');
        if (zoomTransformRef.current) {
            g.attr('transform', zoomTransformRef.current.toString());
        }

        const zoom = d3.zoom<SVGSVGElement, unknown>()
            .scaleExtent([0.1, 4])
            .on('zoom', (event: d3.D3ZoomEvent<SVGSVGElement, unknown>) => {
                g.attr('transform', event.transform.toString());
                zoomTransformRef.current = event.transform;
            });

        svg.call(zoom);
        zoomRef.current = zoom;
        if (zoomTransformRef.current) {
            svg.call(zoom.transform, zoomTransformRef.current);
        }

        svg.on('click', () => {
            setSelectedNodeId(null);
            setSelectedNodeData(null);
        });

        const simulation = d3.forceSimulation<NodeData>(nodes)
            .force('link', d3.forceLink<NodeData, LinkData>(links).id((d) => d.id).distance(100))
            .force('charge', d3.forceManyBody().strength(-300))
            .force('center', d3.forceCenter(width / 2, height / 2))
            .force('collision', d3.forceCollide().radius(40));

        const link = g.append('g')
            .attr('class', 'links')
            .selectAll('line')
            .data(links)
            .join('line')
            .attr('stroke', (d) => d.type === 'connection' ? '#166ee1' : '#ff9f43')
            .attr('stroke-opacity', (d) => {
                if (!selectedNodeId) return 0.6;
                const sourceId = typeof d.source === 'string' ? d.source : d.source.id;
                const targetId = typeof d.target === 'string' ? d.target : d.target.id;
                return (sourceId === selectedNodeId || targetId === selectedNodeId) ? 0.6 : 0.1;
            })
            .attr('stroke-width', 2)
            .attr('stroke-dasharray', (d) => d.type === 'meeting-attendance' ? '5,3' : 'none');

        const node = g.append('g')
            .attr('class', 'nodes')
            .selectAll<SVGGElement, NodeData>('g')
            .data(nodes)
            .join('g')
            .call(d3.drag<SVGGElement, NodeData>()
                .on('start', (event: d3.D3DragEvent<SVGGElement, NodeData, NodeData>) => {
                    if (!event.active) simulation.alphaTarget(0.3).restart();
                    event.subject.fx = event.subject.x;
                    event.subject.fy = event.subject.y;
                })
                .on('drag', (event: d3.D3DragEvent<SVGGElement, NodeData, NodeData>) => {
                    event.subject.fx = event.x;
                    event.subject.fy = event.y;
                })
                .on('end', (event: d3.D3DragEvent<SVGGElement, NodeData, NodeData>) => {
                    if (!event.active) simulation.alphaTarget(0);
                    event.subject.fx = event.subject.x ?? event.x;
                    event.subject.fy = event.subject.y ?? event.y;
                    nodeStateRef.current.set(event.subject.id, {
                        x: event.subject.x,
                        y: event.subject.y,
                        fx: event.subject.fx,
                        fy: event.subject.fy,
                    });
                }));

        const getGenderColor = (gender: string | null) => {
            if (gender === 'M') return '#166ee1';
            if (gender === 'F') return '#dd04a8';
            return '#616670';
        };

        const defs = svg.append('defs');
        nodes.forEach((nodeData) => {
            if (nodeData.avatarUrl) {
                defs.append('pattern')
                    .attr('id', `avatar-${nodeData.id}`)
                    .attr('patternUnits', 'objectBoundingBox')
                    .attr('width', 1)
                    .attr('height', 1)
                    .append('image')
                    .attr('href', nodeData.avatarUrl)
                    .attr('width', 40)
                    .attr('height', 40)
                    .attr('preserveAspectRatio', 'xMidYMid slice');

                defs.append('pattern')
                    .attr('id', `avatar-hover-${nodeData.id}`)
                    .attr('patternUnits', 'objectBoundingBox')
                    .attr('width', 1)
                    .attr('height', 1)
                    .append('image')
                    .attr('href', nodeData.avatarUrl)
                    .attr('width', 60)
                    .attr('height', 60)
                    .attr('preserveAspectRatio', 'xMidYMid slice');
            }
        });

        node.each(function(d) {
            const nodeGroup = d3.select(this);
            if (d.nodeType === 'meeting') {
                nodeGroup.append('rect')
                    .attr('width', 36)
                    .attr('height', 36)
                    .attr('x', -18)
                    .attr('y', -18)
                    .attr('rx', 6)
                    .attr('fill', '#ff9f43')
                    .attr('stroke', '#fff')
                    .attr('stroke-width', 2)
                    .style('cursor', 'grab')
                    .on('click', (_event: MouseEvent) => {
                        _event.stopPropagation();
                        
                        nodes.forEach(n => {
                            n.fx = n.x;
                            n.fy = n.y;
                        });
                        simulation.stop();
                        
                        if (selectedNodeId === d.id) {
                            setSelectedNodeId(null);
                            setSelectedNodeData(null);
                        } else {
                            setSelectedNodeId(d.id);
                            setSelectedNodeData(d);
                        }
                    });
            } else {
                nodeGroup.append('circle')
                    .attr('r', 20)
                    .attr('fill', d.avatarUrl ? `url(#avatar-${d.id})` : getGenderColor(d.gender))
                    .attr('stroke', '#fff')
                    .attr('stroke-width', 2)
                    .style('cursor', 'grab')
                    .on('mouseenter', function() {
                        if (d.avatarUrl) {
                            d3.select(this)
                                .transition()
                                .duration(200)
                                .attr('r', 30)
                                .attr('fill', `url(#avatar-hover-${d.id})`);
                        }
                    })
                    .on('mouseleave', function() {
                        if (d.avatarUrl) {
                            d3.select(this)
                                .transition()
                                .duration(200)
                                .attr('r', 20)
                                .attr('fill', `url(#avatar-${d.id})`);
                        }
                    })
                    .on('click', (_event: MouseEvent) => {
                        _event.stopPropagation();
                        
                        nodes.forEach(n => {
                            n.fx = n.x;
                            n.fy = n.y;
                        });
                        simulation.stop();
                        
                        if (selectedNodeId === d.id) {
                            setSelectedNodeId(null);
                            setSelectedNodeData(null);
                        } else {
                            setSelectedNodeId(d.id);
                            setSelectedNodeData(d);
                        }
                    });
            }
        });

        const getNodeOpacity = (nodeId: string) => {
            if (!selectedNodeId) return 1;
            if (nodeId === selectedNodeId) return 1;
            const connectedLinks = links.filter((l) => {
                const sourceId = typeof l.source === 'string' ? l.source : l.source.id;
                const targetId = typeof l.target === 'string' ? l.target : l.target.id;
                return sourceId === selectedNodeId || targetId === selectedNodeId;
            });
            const connectedNodeIds = new Set<string>();
            connectedLinks.forEach((l) => {
                const sourceId = typeof l.source === 'string' ? l.source : l.source.id;
                const targetId = typeof l.target === 'string' ? l.target : l.target.id;
                connectedNodeIds.add(sourceId);
                connectedNodeIds.add(targetId);
            });
            return connectedNodeIds.has(nodeId) ? 1 : 0.2;
        };

        node.attr('opacity', (d) => getNodeOpacity(d.id));

        node.append('text')
            .text((d) => d.name)
            .attr('text-anchor', 'middle')
            .attr('dy', 35)
            .attr('font-size', '11px')
            .attr('fill', '#374151')
            .attr('class', 'dark:fill-gray-300');

        simulation.on('tick', () => {
            link
                .attr('x1', (d) => (d.source as NodeData).x ?? 0)
                .attr('y1', (d) => (d.source as NodeData).y ?? 0)
                .attr('x2', (d) => (d.target as NodeData).x ?? 0)
                .attr('y2', (d) => (d.target as NodeData).y ?? 0);

            node.attr('transform', (d) => `translate(${d.x ?? 0},${d.y ?? 0})`);
        });

        return () => {
            simulation.stop();
            // Save node positions
            nodes.forEach(node => {
                nodeStateRef.current.set(node.id, {
                    x: node.x,
                    y: node.y,
                    fx: node.fx,
                    fy: node.fy
                });
            });
        };
    }, [peopleRecords, meetingsRecords, dimensions, peopleTable, meetingsTable, showDirectConnections, showMeetings, showMeetingNodes]);

    if (!configuredPeopleTable || !configuredMeetingsTable) {
        return (
            <div className="flex flex-col items-center justify-center h-full bg-gray-gray50 dark:bg-gray-800">
                <p className="text-gray-500 dark:text-gray-400 text-lg mb-2">请先配置数据表</p>
                <p className="text-gray-400 dark:text-gray-500 text-sm">在右侧属性面板选择“人员表”和“会议表”</p>
            </div>
        );
    }

    if (!peopleRecords || peopleRecords.length === 0) {
        return (
            <div className="flex flex-col items-center justify-center h-full bg-gray-gray50 dark:bg-gray-800">
                <p className="text-gray-500 dark:text-gray-400 text-lg mb-2">暂无联系人</p>
                <p className="text-gray-400 dark:text-gray-500 text-sm">添加人员到人员表以可视化你的人脉网络</p>
            </div>
        );
    }

    return (
        <div ref={containerRef} className="w-full h-full bg-gray-gray50 dark:bg-gray-800 relative">
            <div className="absolute top-4 left-4 bg-white dark:bg-gray-700 rounded-md shadow-md p-3 z-10">
                <h2 className="text-base font-semibold text-gray-800 dark:text-gray-100 mb-2">人脉关系图</h2>
                <div className="flex flex-col gap-2 text-sm">
                    <label className="flex items-center gap-2 cursor-pointer">
                        <input
                            type="checkbox"
                            checked={showDirectConnections}
                            onChange={(e) => setShowDirectConnections(e.target.checked)}
                            className="w-4 h-4 rounded accent-blue-blue"
                        />
                        <div className="w-4 h-1 bg-blue-blue rounded"></div>
                        <span className="text-gray-600 dark:text-gray-300">直接关系</span>
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer">
                        <input
                            type="checkbox"
                            checked={showMeetings}
                            onChange={(e) => setShowMeetings(e.target.checked)}
                            className="w-4 h-4 rounded accent-orange-orange"
                        />
                        <div className="w-4 h-1 bg-orange-orange rounded" style={{ borderStyle: 'dashed' }}></div>
                        <span className="text-gray-600 dark:text-gray-300">会议参与</span>
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer">
                        <input
                            type="checkbox"
                            checked={showMeetingNodes}
                            onChange={(e) => setShowMeetingNodes(e.target.checked)}
                            className="w-4 h-4 rounded accent-orange-orange"
                        />
                        <div className="w-3 h-3 bg-orange-orange rounded"></div>
                        <span className="text-gray-600 dark:text-gray-300">会议或见面</span>
                    </label>
                </div>
                <div className="flex flex-col gap-1 mt-3 pt-2 border-t border-gray-200 dark:border-gray-600">
                    <p className="text-xs text-gray-500 dark:text-gray-400 font-medium">性别</p>
                    <div className="flex items-center gap-2">
                        <div className="w-3 h-3 rounded-full bg-blue-blue"></div>
                        <span className="text-xs text-gray-600 dark:text-gray-300">男</span>
                    </div>
                    <div className="flex items-center gap-2">
                        <div className="w-3 h-3 rounded-full bg-pink-pink"></div>
                        <span className="text-xs text-gray-600 dark:text-gray-300">女</span>
                    </div>
                    <div className="flex items-center gap-2">
                        <div className="w-3 h-3 rounded-full bg-gray-400"></div>
                        <span className="text-xs text-gray-600 dark:text-gray-300">未知</span>
                    </div>
                </div>
                <div className="flex flex-col gap-1 mt-3 pt-2 border-t border-gray-200 dark:border-gray-600">
                    <p className="text-xs text-gray-500 dark:text-gray-400 font-medium">节点类型</p>
                    <div className="flex items-center gap-2">
                        <div className="w-3 h-3 rounded-full bg-gray-400"></div>
                        <span className="text-xs text-gray-600 dark:text-gray-300">人员</span>
                    </div>
                    <div className="flex items-center gap-2">
                        <div className="w-3 h-3 rounded bg-orange-orange"></div>
                        <span className="text-xs text-gray-600 dark:text-gray-300">会议</span>
                    </div>
                </div>
                <p className="text-xs text-gray-400 dark:text-gray-500 mt-2">拖拽节点 • 滚动缩放</p>
            </div>
            <div className="absolute bottom-4 left-4 bg-white dark:bg-gray-700 rounded-md shadow-md p-2 z-10 flex flex-col gap-1">
                <button
                    onClick={() => {
                        if (svgRef.current && zoomRef.current) {
                            const svg = d3.select(svgRef.current);
                            svg.transition().duration(300).call(zoomRef.current.scaleBy, 1.3);
                        }
                    }}
                    className="bg-white hover:bg-black/5 dark:bg-gray-600 dark:hover:bg-white/5 dark:text-white p-2 rounded-md shadow-xs hover:shadow-sm hover:cursor-pointer"
                    title="放大"
                >
                    <MagnifyingGlassPlusIcon size={20} />
                </button>
                <button
                    onClick={() => {
                        if (svgRef.current && zoomRef.current) {
                            const svg = d3.select(svgRef.current);
                            svg.transition().duration(300).call(zoomRef.current.scaleBy, 0.7);
                        }
                    }}
                    className="bg-white hover:bg-black/5 dark:bg-gray-600 dark:hover:bg-white/5 dark:text-white p-2 rounded-md shadow-xs hover:shadow-sm hover:cursor-pointer"
                    title="缩小"
                >
                    <MagnifyingGlassMinusIcon size={20} />
                </button>
                <button
                    onClick={() => {
                        if (svgRef.current && zoomRef.current) {
                            const svg = d3.select(svgRef.current);
                            const nodes = svg.selectAll<SVGGElement, NodeData>('.nodes g').data();
                            if (nodes.length > 0) {
                                let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
                                nodes.forEach(n => {
                                    if (n.x !== undefined && n.y !== undefined) {
                                        minX = Math.min(minX, n.x);
                                        maxX = Math.max(maxX, n.x);
                                        minY = Math.min(minY, n.y);
                                        maxY = Math.max(maxY, n.y);
                                    }
                                });
                                const padding = 60;
                                const contentWidth = maxX - minX + padding * 2;
                                const contentHeight = maxY - minY + padding * 2;
                                const centerX = (minX + maxX) / 2;
                                const centerY = (minY + maxY) / 2;
                                const scale = Math.min(
                                    dimensions.width / contentWidth,
                                    dimensions.height / contentHeight,
                                    1
                                );
                                const translateX = dimensions.width / 2 - centerX * scale;
                                const translateY = dimensions.height / 2 - centerY * scale;
                                const transform = d3.zoomIdentity.translate(translateX, translateY).scale(scale);
                                svg.transition().duration(500).call(zoomRef.current.transform, transform);
                            }
                        }
                    }}
                    className="bg-white hover:bg-black/5 dark:bg-gray-600 dark:hover:bg-white/5 dark:text-white p-2 rounded-md shadow-xs hover:shadow-sm hover:cursor-pointer"
                    title="居中内容"
                >
                    <CrosshairIcon size={20} />
                </button>
            </div>
            <svg
                ref={svgRef}
                width={dimensions.width}
                height={dimensions.height}
                className="w-full h-full"
            />
            {selectedNodeData && (
                <div className="absolute top-4 right-4 bg-white dark:bg-gray-700 rounded-md shadow-md p-4 z-10 w-72 max-h-[80vh] overflow-y-auto">
                    <div className="flex justify-between items-start mb-3">
                        <h3 className="text-base font-semibold text-gray-800 dark:text-gray-100 truncate pr-2">
                            {selectedNodeData.name}
                        </h3>
                        <button
                            onClick={() => {
                                setSelectedNodeId(null);
                                setSelectedNodeData(null);
                            }}
                            className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 flex-shrink-0"
                        >
                            <XIcon size={18} />
                        </button>
                    </div>
                    <div className="flex flex-col gap-3">
                        {selectedNodeData.nodeType === 'person' ? (
                            <>
                                {selectedNodeData.avatarUrl && (
                                    <div className="flex justify-center">
                                        <img
                                            src={selectedNodeData.avatarUrl}
                                            alt={selectedNodeData.name}
                                            className="w-20 h-20 rounded-full object-cover border-2 border-gray-200 dark:border-gray-600"
                                        />
                                    </div>
                                )}
                                <div className="text-sm">
                                    <span className="text-gray-500 dark:text-gray-400">类型: </span>
                                    <span className="text-gray-700 dark:text-gray-200">人员</span>
                                </div>
                                {selectedNodeData.gender && (
                                    <div className="text-sm">
                                        <span className="text-gray-500 dark:text-gray-400">性别: </span>
                                        <span className="text-gray-700 dark:text-gray-200">
                                            {selectedNodeData.gender === 'M' ? '男' : selectedNodeData.gender === 'F' ? '女' : selectedNodeData.gender}
                                        </span>
                                    </div>
                                )}
                                <div className="text-sm">
                                    <span className="text-gray-500 dark:text-gray-400">关系数: </span>
                                    <span className="text-gray-700 dark:text-gray-200">{selectedNodeData.connections.length}</span>
                                </div>
                                <div className="text-sm">
                                    <span className="text-gray-500 dark:text-gray-400">会议数: </span>
                                    <span className="text-gray-700 dark:text-gray-200">{selectedNodeData.meetings.length}</span>
                                </div>
                            </>
                        ) : (
                            <>
                                <div className="text-sm">
                                    <span className="text-gray-500 dark:text-gray-400">类型: </span>
                                    <span className="text-gray-700 dark:text-gray-200">会议</span>
                                </div>
                            </>
                        )}
                        {enableExpandRecord && (
                            <button
                                onClick={() => {
                                    if (selectedNodeData.nodeType === 'person') {
                                        const record = peopleRecords?.find(r => r.id === selectedNodeData.id);
                                        if (record && peopleTable?.hasPermissionToExpandRecords()) {
                                            expandRecord(record);
                                        }
                                    } else {
                                        const record = meetingsRecords?.find(r => r.id === selectedNodeData.id);
                                        if (record && meetingsTable?.hasPermissionToExpandRecords()) {
                                            expandRecord(record);
                                        }
                                    }
                                }}
                                className="mt-2 w-full flex items-center justify-center gap-2 bg-blue-blue text-white px-3 py-1.5 rounded-md shadow-xs hover:shadow-sm hover:cursor-pointer hover:bg-blue-blueDark1"
                            >
                                <ArrowSquareOutIcon size={16} />
                                <span>查看详情</span>
                            </button>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
}

initializeBlock({ interface: () => <NetworkVisualization /> });
